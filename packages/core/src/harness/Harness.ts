import dns from 'node:dns'
import { realpath } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { createPublicLookup, isNotPublicAddressError, isPathInside, isPublicAddress, memo, read } from '@internals/utils'
import { Diagnostics } from '../diagnostics.ts'
import { host } from '../host.ts'
import { getInputKind } from '../input.ts'
import type { Input } from '../types.ts'
import { isDenied, expand, hostOf, isGlob, matchesHost, matchesPath, portOf, usesProxy } from './match.ts'
import { nodeTransport } from './nodeTransport.ts'
import { defaultSecurity } from './defaults.ts'
import { foldNet, foldRead, narrowOnly } from './policy.ts'
import type { NetPolicy, ReadPolicy } from './policy.ts'
import type { Security } from './types.ts'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
// The cap for a caller that sets no deadline, such as the registry request of the CLI. A spec read stops earlier.
const TIMEOUT_MS = 60_000
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'user-agent'])

type Verdict = { refusal: string } | { guard: boolean; proxy: boolean }

/**
 * What a harness enforces, after the built-in rules and the `security` of a config are merged.
 * `folders` are always readable, such as a git checkout.
 */
export type HarnessOptions = {
  root: string
  read: ReadPolicy
  net: NetPolicy
  folders?: Array<string>
  /**
   * `true` when the config of the run cannot open a host, which the refusal message then says.
   */
  locked?: boolean
  /**
   * `true` for a run whose config sets no `security`. A read the `read.deny` list would refuse then warns
   * and goes ahead, and every host is fetched.
   * @note A later minor refuses those reads.
   */
  warnOnly?: boolean
}

// Without the query string and credentials, which may hold a token.
function display(url: URL): string {
  return `${url.origin}${url.pathname}`
}

function refuse({ target, reason, help, cause }: { target: string; reason: string; help: string; cause?: unknown }): never {
  throw new Diagnostics.Error({
    code: Diagnostics.code.accessRefused,
    severity: 'error',
    message: `Refused ${target}: ${reason}.`,
    help,
    location: { kind: 'config' },
    cause: cause instanceof Error ? cause : undefined,
  })
}

// Reports a read that a config with `security` would refuse, and lets it through.
function warnRead({ file, reason }: { file: string; reason: string }): void {
  Diagnostics.report({
    code: Diagnostics.code.accessRefused,
    severity: 'warning',
    message: `Read the local file ${file}, but ${reason}. A later minor version of Kubb refuses this read.`,
    help: 'Move the file inside the project or inline the schema. To keep reading it, add `security` to the config and allow the file there.',
    location: { kind: 'config' },
  })
}

// A redirect to another origin keeps only headers that cannot hold a credential.
function forwardHeaders({ headers, from, to }: { headers: Headers; from: URL; to: URL }): Headers {
  if (from.origin === to.origin) return headers
  return new Headers([...headers].filter(([name]) => SAFE_HEADERS.has(name)))
}

// Where a redirect answer points, or `undefined` for any other answer.
function redirectOf({ url, response, hop }: { url: URL; response: Response; hop: number }): URL | undefined {
  const location = response.headers.get('location')
  if (!REDIRECTS.has(response.status) || !location) return undefined
  const next = new URL(location, url)
  const stop = (message: string): never => {
    void response.body?.cancel()
    throw new Error(message)
  }
  if (hop === MAX_REDIRECTS) stop(`Stopped after ${MAX_REDIRECTS} redirects at ${display(url)}`)
  if (url.protocol === 'https:' && next.protocol === 'http:') stop(`Refused a redirect from https to http: ${display(next)}`)

  return next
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
 * set of the run, and a refusal throws `KUBB_ACCESS_REFUSED`.
 *
 * @example
 * ```ts
 * const harness = createHarness({ root: process.cwd(), input: './openapi.yaml' })
 * const schema = await harness.read('./schemas/Pet.yaml')
 * const response = await harness.fetch('https://petstore3.swagger.io/api/v3/openapi.json')
 * ```
 */
export class Harness {
  readonly #options: HarnessOptions
  readonly #publicLookup = createPublicLookup()

  constructor(options: HarnessOptions) {
    const { net: netPolicy } = options
    if (netPolicy.mode === 'list' && netPolicy.public && !netPolicy.proxy && !netPolicy.transport.guarded) {
      throw new Error(
        'This run only reaches public hosts, which needs a transport that opens its socket with `lookup`. Set `guarded: true` on the transport once it does, or use `nodeTransport`.',
      )
    }
    this.#options = options
  }

  /**
   * A copy of this harness that may also read `folder`, such as a git checkout Kubb made for the input.
   */
  get warnOnly(): boolean {
    return this.#options.warnOnly ?? false
  }

  withFolder(folder: string): Harness {
    return new Harness({ ...this.#options, folders: [...(this.#options.folders ?? []), folder] })
  }

  async #isInside({ file, folder }: { file: string; folder: string }): Promise<boolean> {
    if (matchesPath({ pattern: folder, file, root: this.#options.root })) return true
    if (isGlob(folder)) return false
    const real = await realpath(expand({ pattern: folder, root: this.#options.root })).catch(() => undefined)
    return real !== undefined && isPathInside(file, real)
  }

  async #readRefusal({ resolved, real }: { resolved: string; real: string }): Promise<string | undefined> {
    const { root, folders: granted = [] } = this.#options
    const { mode, allow, deny, extensions } = this.#options.read
    const denied = deny.find((pattern) => [resolved, real].some((file) => isDenied({ pattern, file, root })))
    if (denied) return `it matches the deny pattern \`${denied}\``
    if (mode === 'all') return undefined
    if ([resolved, real].some((file) => !extensions.includes(path.extname(file).toLowerCase()))) {
      return `a \`$ref\` file must end in ${extensions.join(', ')}`
    }
    const folders = mode === 'list' ? [...granted, ...allow] : granted
    // The real path decides, so a link inside an allowed folder cannot point outside it.
    const inside = await Promise.all(folders.map((folder) => this.#isInside({ file: real, folder })))
    return inside.includes(true) ? undefined : 'it is outside the folders this run may read'
  }

  /**
   * Reads a local file as UTF-8 text. A relative path starts at the config `root`.
   * Throws `KUBB_ACCESS_REFUSED` for a file the `read` rules do not allow.
   */
  async read(file: string): Promise<string> {
    const resolved = path.resolve(this.#options.root, file)
    const real = await realpath(resolved).catch(() => resolved)
    const reason = await this.#readRefusal({ resolved, real })
    if (reason && this.warnOnly) warnRead({ file: resolved, reason })
    else if (reason) {
      refuse({
        target: `the local file ${resolved}`,
        reason,
        help: 'Move the file inside the project or inline the schema. To allow its folder, add it to `read.allow` in `security`.',
      })
    }

    return read(real)
  }

  #denial(url: URL): string | undefined {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return `only http and https URLs are fetched, not ${url.protocol}`
    if (url.username || url.password) return 'the URL holds credentials'
    if (this.#options.net.mode === 'none') return 'this run has no network access'
    const denied = this.#options.net.deny.find((pattern) => matchesHost({ pattern, url }))
    return denied && `the host matches the deny pattern \`${denied}\``
  }

  // A host in `net.allow`, which includes the host of the input.
  #trusts(url: URL): boolean {
    return this.#options.net.allow.some((pattern) => matchesHost({ pattern, url }))
  }

  #decide(url: URL): Verdict {
    const { mode, proxy } = this.#options.net
    const denial = this.#denial(url)
    if (denial) return { refusal: denial }
    // Without a proxy in the environment, or for a host on NO_PROXY, the connection is direct and the address check stays on.
    const viaProxy = proxy && usesProxy(url)
    if (mode === 'all' || this.#trusts(url)) return { guard: false, proxy: viaProxy }
    if (!this.#options.net.public)
      return {
        refusal: this.#options.locked ? 'this run reaches only hosts it already trusts, and its config cannot add one' : 'the host is not in `net.allow`',
      }
    const name = hostOf(url)
    if (net.isIP(name) && !isPublicAddress(name)) return { refusal: 'the host is not a public address' }
    // Behind a proxy the lookup resolves the proxy, so only the hostname can be checked.
    return { guard: !viaProxy, proxy: viaProxy }
  }

  /**
   * Whether the `net` rules let this run request `url`. It checks the host lists and an IP address
   * in the URL, not what a hostname resolves to. For code that connects on its own, such as `git`.
   */
  allows(url: string | URL): boolean {
    if (this.warnOnly) return true
    return URL.canParse(url) && !('refusal' in this.#decide(new URL(url)))
  }

  async #request({ url, hop, headers, signal }: { url: URL; hop: number; headers: Headers; signal: AbortSignal }): Promise<Response> {
    const help = 'To allow the host, add it to `net.allow` in `security`.'
    const verdict = this.#decide(url)
    if ('refusal' in verdict) return refuse({ target: display(url), reason: verdict.refusal, help })

    const { transport } = this.#options.net
    if (verdict.guard && !transport.guarded) return refuse({ target: display(url), reason: 'the transport does not check addresses and no proxy is set', help })
    const lookup = verdict.guard ? this.#publicLookup : plainLookup
    const response = await transport.fetch(url, { signal, headers, lookup, proxy: verdict.proxy }).catch((error: unknown) => {
      if (isNotPublicAddressError(error)) return refuse({ target: display(url), reason: 'the host is not a public address', help, cause: error })
      throw error
    })

    const next = redirectOf({ url, response, hop })
    if (!next) return response
    await response.body?.cancel()

    return this.#request({ url: next, hop: hop + 1, headers: forwardHeaders({ headers, from: url, to: next }), signal })
  }

  /**
   * Sends a GET request and follows up to 5 redirects, with the `net` rules checked for every hop.
   * It stops after 60 seconds. Throws `KUBB_ACCESS_REFUSED` for a host the rules do not allow.
   */
  async fetch(url: string | URL, { headers, signal }: { headers?: HeadersInit; signal?: AbortSignal } = {}): Promise<Response> {
    if (this.warnOnly) return globalThis.fetch(url, { headers, signal })
    const timeout = AbortSignal.timeout(TIMEOUT_MS)

    return this.#request({ url: new URL(url), hop: 0, headers: new Headers(headers), signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  }
}

// What the config's own `input` opens: the folder of a file, or the host of a URL or git repository.
function trustedInput({ root, input }: { root: string; input: Input | undefined }): Record<'folders' | 'hosts', Array<string>> {
  if (typeof input !== 'string') return { folders: [], hosts: [] }
  const kind = getInputKind(input)
  // The URL parser reads `C:/spec.yaml` as a URL with the scheme `c:`, so a URL that is not http is a file too.
  const isFile = kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
  if (isFile) return { folders: [path.dirname(path.resolve(root, input))], hosts: [] }
  // A git input names its repository after `git+`.
  const target = input.replace(/^git\+/, '')
  if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) return { folders: [], hosts: [] }
  const url = new URL(target)

  return { folders: [], hosts: [`${url.hostname}:${portOf(url)}`] }
}

/**
 * Builds the harness for one run: the built-in rules, with the `security` of the config added.
 * `input` is the input the config itself names, which is trusted: the folder of a local file is readable
 * wherever local files are, and the origin of a URL is allowed.
 * With `locked`, the config can only close the run further, for a host that may not have written it.
 */
export function createHarness({ root, input, security = {}, locked = false }: { root: string; input?: Input; security?: Security; locked?: boolean }): Harness {
  const levels = [defaultSecurity, locked ? narrowOnly(security) : security]
  const readPolicy = levels.reduce<ReadPolicy>((policy, set) => foldRead({ policy, value: set?.read }), { mode: 'none', allow: [], deny: [], extensions: [] })
  const netPolicy = levels.reduce<NetPolicy>((policy, set) => foldNet({ policy, value: set?.net }), {
    mode: 'none',
    public: true,
    allow: [],
    deny: [],
    proxy: false,
    transport: nodeTransport,
  })
  const trusted = trustedInput({ root, input })

  return new Harness({
    root,
    read: readPolicy.mode === 'none' ? readPolicy : { ...readPolicy, allow: [...readPolicy.allow, ...trusted.folders] },
    net: { ...netPolicy, allow: [...netPolicy.allow, ...trusted.hosts] },
    locked,
  })
}

/**
 * The harness of a config without `security`: it reads every file and host, and warns for a file on
 * the built-in `read.deny` list.
 */
function createWarnOnlyHarness({ root }: { root: string }): Harness {
  return new Harness({
    root,
    read: { mode: 'all', allow: [], deny: [...defaultSecurity.read.deny], extensions: [] },
    net: { mode: 'all', public: true, allow: [], deny: [], proxy: false, transport: nodeTransport },
    warnOnly: true,
  })
}

// Freed with the `security` object of the config, so a long-running host does not keep old harnesses.
const harnesses = memo.create<Security, Map<string, Harness>>({ weak: true })
// One per root, so an adapter that caches a parse by its harness reuses it across builds.
const warnOnlyHarnesses = memo.create<string, Harness>()

/**
 * The harness of a run: the one its host passed, or one built from the config's own `security`.
 * Without either, a warn-only harness that reads every file and host.
 */
export function resolveHarness({ config, harness }: { config: { root?: string; input?: Input; security?: Security }; harness?: Harness }): Harness {
  const { security, input } = config
  if (harness) return harness
  const root = path.resolve(config.root || host.cwd())
  if (!security) return memo(warnOnlyHarnesses, root, () => createWarnOnlyHarness({ root }))
  // One harness per config, so an adapter that caches a parse by its harness reuses it.
  const key = [root, typeof input === 'string' ? input : ''].join('\0')
  const built = memo(harnesses, security, () => memo.create<string, Harness>())

  return memo(built, key, () => createHarness({ root, input, security }))
}
