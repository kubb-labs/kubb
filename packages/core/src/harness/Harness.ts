import dns from 'node:dns'
import { realpath } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createPublicLookup, isNotPublicAddressError, isPathInside, isPublicAddress, read, toPosixPath } from '@internals/utils'
import { Diagnostics } from '../diagnostics.ts'
import { getInputKind } from '../input.ts'
import type { Input } from '../types.ts'
import { defaultSecurity } from './defaults.ts'
import { nodeTransport } from './nodeTransport.ts'
import type { Security, SecurityKind, SecurityNet, SecurityRead, SecuritySet, Transport } from './types.ts'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const TIMEOUT_MS = 60_000
const MAX_BYTES = 50 * 1024 * 1024
const SHARED_KINDS = new Set<SecurityKind>(['sandbox', 'managed'])
const GLOB_TOKENS: Record<string, string> = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }

type Mode = 'none' | 'list' | 'all'

type ReadPolicy = {
  mode: Mode
  allow: Array<string>
  deny: Array<string>
  extensions: Array<string>
}

type NetPolicy = {
  mode: Mode
  public: boolean
  allow: Array<string>
  deny: Array<string>
  proxy: boolean
  transport: Transport
}

type Verdict = { refusal: string } | { guard: boolean }

/**
 * What a harness enforces, after the sets of a `security` config are merged for one kind of run.
 */
export type HarnessOptions = {
  /**
   * The folder that relative paths and patterns start from.
   */
  root: string
  read: ReadPolicy
  net: NetPolicy
  /**
   * Folders that are always readable, such as the git checkout a managed agent made.
   */
  folders?: Array<string>
}

function foldRead({ policy, value }: { policy: ReadPolicy; value: SecurityRead | undefined }): ReadPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  const { allow = [], deny = [], extensions = [] } = Array.isArray(value) ? { allow: value } : value

  return {
    mode: 'list',
    allow: [...policy.allow, ...allow],
    deny: [...policy.deny, ...deny],
    extensions: [...policy.extensions, ...extensions],
  }
}

function foldNet({ policy, value }: { policy: NetPolicy; value: SecurityNet | undefined }): NetPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  if (Array.isArray(value)) return { ...policy, mode: 'list', public: false, allow: [...policy.allow, ...value] }

  return {
    mode: 'list',
    // A list before this object means only those hosts, which an object without `public` keeps.
    public: value.public ?? (policy.mode === 'list' ? policy.public : true),
    allow: [...policy.allow, ...(value.allow ?? [])],
    deny: [...policy.deny, ...(value.deny ?? [])],
    proxy: value.proxy ?? policy.proxy,
    transport: value.transport ?? policy.transport,
  }
}

function denyOf(value: SecurityRead | SecurityNet | undefined): Array<string> {
  return typeof value === 'object' && !Array.isArray(value) ? (value.deny ?? []) : []
}

// A shared kind takes only the deny lists of the config's `default`, so a wide default never opens it.
function levelsOf({ security, kind }: { security: Security; kind: SecurityKind }): Array<SecuritySet | undefined> {
  const own = SHARED_KINDS.has(kind) ? { read: { deny: denyOf(security.default?.read) }, net: { deny: denyOf(security.default?.net) } } : security.default

  return [defaultSecurity.default, own, defaultSecurity[kind], security[kind]]
}

function globToRegExp(glob: string): RegExp {
  let depth = 0
  const source = glob.replace(/\*\*\/|\*\*|[*?{},]|[.+^$()|[\]\\]/g, (token) => {
    if (token === '{') {
      depth++
      return '(?:'
    }
    if (token === '}' && depth > 0) {
      depth--
      return ')'
    }
    if (token === ',' && depth > 0) return '|'
    return GLOB_TOKENS[token] ?? `\\${token}`
  })

  return new RegExp(`^${source}$`)
}

function isGlob(pattern: string): boolean {
  return /[*?{]/.test(pattern)
}

function expand({ pattern, root }: { pattern: string; root: string }): string {
  if (pattern.startsWith('**/')) return pattern
  if (pattern.startsWith('~/')) return path.join(os.homedir(), pattern.slice(2))
  return path.resolve(root, pattern)
}

function matchesPath({ pattern, file, root }: { pattern: string; file: string; root: string }): boolean {
  const absolute = expand({ pattern, root })
  if (!isGlob(pattern)) return isPathInside(file, absolute)
  return globToRegExp(toPosixPath(absolute)).test(toPosixPath(file))
}

// As in Vite's `server.fs.deny`, a pattern without a slash matches the file name in any folder.
function isDenied({ pattern, file, root }: { pattern: string; file: string; root: string }): boolean {
  if (!pattern.includes('/')) return globToRegExp(pattern).test(path.basename(file))
  return matchesPath({ pattern, file, root })
}

function hostOf(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
}

function matchesHost({ pattern, url }: { pattern: string; url: URL }): boolean {
  const [, name = '', port] = /^(.*?)(?::(\d+))?$/.exec(pattern.toLowerCase()) ?? []
  if (port && port !== (url.port || (url.protocol === 'https:' ? '443' : '80'))) return false
  const host = hostOf(url)
  if (name.startsWith('*.')) return host.endsWith(name.slice(1))
  return host === name.replace(/^\[|\]$/g, '')
}

// Without the query string and credentials, which may hold a token.
function display(url: URL): string {
  return `${url.origin}${url.pathname}`
}

function refuse({ target, reason, help, cause }: { target: string; reason: string; help: string; cause?: unknown }): never {
  throw new Diagnostics.Error({
    code: Diagnostics.code.refRefused,
    severity: 'error',
    message: `Refused ${target}: ${reason}.`,
    help,
    location: { kind: 'config' },
    cause: cause instanceof Error ? cause : undefined,
  })
}

function limitBody(response: Response): Response {
  if (!response.body) return response
  let total = 0
  const limit = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength
      if (total > MAX_BYTES) return controller.error(new Error('The response is larger than 50 MB'))
      controller.enqueue(chunk)
    },
  })

  return new Response(response.body.pipeThrough(limit), { status: response.status, statusText: response.statusText, headers: response.headers })
}

const plainLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    const [first] = addresses ?? []
    if (error || !first) return callback(error ?? new Error(`${hostname} has no address`), '', 0)
    return options.all ? callback(null, addresses) : callback(null, first.address, first.family)
  })
}

/**
 * The one place Kubb reads untrusted targets through: a local file or a URL that a spec names in a
 * `$ref`, and the requests Kubb makes itself. It allows or refuses each target by the `security`
 * set of the run, and a refusal throws `KUBB_REF_REFUSED`.
 *
 * @example
 * ```ts
 * const harness = createHarness({ root: process.cwd(), input: './openapi.yaml' }, { kind: 'ci' })
 * const schema = await harness.read('./schemas/Pet.yaml')
 * const response = await harness.fetch('https://petstore3.swagger.io/api/v3/openapi.json')
 * ```
 */
export class Harness {
  readonly #root: string
  readonly #read: ReadPolicy
  readonly #net: NetPolicy
  readonly #folders: Array<string>
  readonly #publicLookup = createPublicLookup()

  constructor({ root, read: readPolicy, net: netPolicy, folders = [] }: HarnessOptions) {
    if (netPolicy.mode === 'list' && netPolicy.public && !netPolicy.proxy && !netPolicy.transport.guarded) {
      throw new Error(
        'This run only reaches public hosts, which needs a transport that opens its socket with `lookup`. Set `guarded: true` on the transport once it does, or use `nodeTransport`.',
      )
    }
    this.#root = root
    this.#read = readPolicy
    this.#net = netPolicy
    this.#folders = folders
  }

  async #isInside({ file, folder }: { file: string; folder: string }): Promise<boolean> {
    if (matchesPath({ pattern: folder, file, root: this.#root })) return true
    if (isGlob(folder)) return false
    const real = await realpath(expand({ pattern: folder, root: this.#root })).catch(() => undefined)
    return real !== undefined && isPathInside(file, real)
  }

  async #readRefusal({ resolved, real }: { resolved: string; real: string }): Promise<string | undefined> {
    const { mode, allow, deny, extensions } = this.#read
    const root = this.#root
    const denied = deny.find((pattern) => [resolved, real].some((file) => isDenied({ pattern, file, root })))
    if (denied) return `it matches the deny pattern \`${denied}\``
    if ([resolved, real].some((file) => !extensions.includes(path.extname(file).toLowerCase()))) {
      return `a \`$ref\` file must end in ${extensions.join(', ')}`
    }
    if (mode === 'all') return undefined
    const folders = mode === 'list' ? [...this.#folders, ...allow] : this.#folders
    // The real path decides, so a link inside an allowed folder cannot point outside it.
    const inside = await Promise.all(folders.map((folder) => this.#isInside({ file: real, folder })))
    return inside.includes(true) ? undefined : 'it is outside the folders this run may read'
  }

  /**
   * Reads a local file as UTF-8 text. A relative path starts at the config `root`.
   * Throws `KUBB_REF_REFUSED` for a file the `read` rules do not allow.
   */
  async read(file: string): Promise<string> {
    const resolved = path.resolve(this.#root, file)
    const real = await realpath(resolved).catch(() => resolved)
    const reason = await this.#readRefusal({ resolved, real })
    if (reason) {
      refuse({
        target: `the local file ${resolved}`,
        reason,
        help: 'Move the file inside the project or inline the schema. To allow its folder, add it to `read.allow` of the `security` set for this run.',
      })
    }

    return read(real)
  }

  #decide(url: URL): Verdict {
    const { mode, allow, deny, proxy } = this.#net
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { refusal: `only http and https URLs are fetched, not ${url.protocol}` }
    if (url.username || url.password) return { refusal: 'the URL holds credentials' }
    if (mode === 'none') return { refusal: 'this run has no network access' }
    const denied = deny.find((pattern) => matchesHost({ pattern, url }))
    if (denied) return { refusal: `the host matches the deny pattern \`${denied}\`` }
    if (mode === 'all' || allow.some((pattern) => matchesHost({ pattern, url }))) return { guard: false }
    if (!this.#net.public) return { refusal: 'the host is not in `net.allow`' }
    const host = hostOf(url)
    if (net.isIP(host) && !isPublicAddress(host)) return { refusal: 'the host is not a public address' }
    // Behind a proxy the lookup resolves the proxy, so only the hostname can be checked.
    return { guard: !proxy }
  }

  /**
   * Whether the `net` rules let this run request `url`. It checks the host lists and an IP address
   * in the URL, not what a hostname resolves to. For code that connects on its own, such as `git`.
   */
  allows(url: string | URL): boolean {
    return URL.canParse(url) && !('refusal' in this.#decide(new URL(url)))
  }

  async #request({ url, hop, headers, signal }: { url: URL; hop: number; headers: Headers; signal: AbortSignal }): Promise<Response> {
    const help = 'To allow the host, add it to `net.allow` of the `security` set for this run.'
    const verdict = this.#decide(url)
    if ('refusal' in verdict) return refuse({ target: display(url), reason: verdict.refusal, help })

    const { transport, proxy } = this.#net
    const lookup = verdict.guard ? this.#publicLookup : plainLookup
    const response = await transport.fetch(url, { signal, headers, lookup, proxy }).catch((error: unknown) => {
      if (isNotPublicAddressError(error)) return refuse({ target: display(url), reason: 'the host is not a public address', help, cause: error })
      throw error
    })

    const location = response.headers.get('location')
    if (!REDIRECTS.has(response.status) || !location) return limitBody(response)

    await response.body?.cancel()
    if (hop === MAX_REDIRECTS) throw new Error(`Stopped after ${MAX_REDIRECTS} redirects at ${display(url)}`)
    const next = new URL(location, url)
    if (url.protocol === 'https:' && next.protocol === 'http:') throw new Error(`Refused a redirect from https to http: ${display(next)}`)

    return this.#request({ url: next, hop: hop + 1, headers, signal })
  }

  /**
   * Sends a GET request and follows up to 5 redirects, with the `net` rules checked for every hop.
   * It stops after 60 seconds or 50 MB. Throws `KUBB_REF_REFUSED` for a host the rules do not allow.
   */
  fetch(url: string | URL, { headers, signal }: { headers?: HeadersInit; signal?: AbortSignal } = {}): Promise<Response> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)

    return this.#request({ url: new URL(url), hop: 0, headers: new Headers(headers), signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  }
}

/**
 * Builds the harness for one run: the built-in set for `kind`, with the sets of `security` added.
 * The folder of a local `input` file is readable wherever local files are, and `checkoutDir` always is.
 *
 * @example
 * ```ts
 * const harness = createHarness(
 *   { root, input: './openapi.yaml', security: { default: { net: { allow: ['specs.corp.internal'] } } } },
 *   { kind: 'ci' },
 * )
 * ```
 */
export function createHarness(
  { root, input, security = {} }: { root: string; input?: Input; security?: Security },
  { kind, checkoutDir }: { kind: SecurityKind; checkoutDir?: string },
): Harness {
  const levels = levelsOf({ security, kind })
  const readPolicy = levels.reduce<ReadPolicy>((policy, set) => foldRead({ policy, value: set?.read }), { mode: 'none', allow: [], deny: [], extensions: [] })
  const netPolicy = levels.reduce<NetPolicy>((policy, set) => foldNet({ policy, value: set?.net }), {
    mode: 'none',
    public: true,
    allow: [],
    deny: [],
    proxy: false,
    transport: nodeTransport,
  })
  const inputDir = typeof input === 'string' && getInputKind(input) === 'file' ? [path.dirname(path.resolve(root, input))] : []

  return new Harness({
    root,
    read: readPolicy.mode === 'none' ? readPolicy : { ...readPolicy, allow: [...readPolicy.allow, ...inputDir] },
    net: netPolicy,
    folders: checkoutDir ? [checkoutDir] : [],
  })
}
