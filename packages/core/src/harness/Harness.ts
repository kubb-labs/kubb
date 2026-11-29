import dns from 'node:dns'
import { realpath } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createPublicLookup, isCIEnvironment, isNotPublicAddressError, isPathInside, isPublicAddress, memo, read, toPosixPath } from '@internals/utils'
import { Diagnostics } from '../diagnostics.ts'
import { host } from '../host.ts'
import { getInputKind } from '../input.ts'
import type { Input } from '../types.ts'
import { defaultSecurity } from './defaults.ts'
import { nodeTransport } from './nodeTransport.ts'
import type { Security, SecurityKind, SecurityNet, SecurityRead, SecuritySet, Transport } from './types.ts'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const TIMEOUT_MS = 60_000
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'user-agent'])
const SHARED_KINDS = new Set<SecurityKind>(['sandbox', 'managed'])
const GLOB_TOKENS: Record<string, string> = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }

export type Mode = 'none' | 'list' | 'all'

export type ReadPolicy = {
  mode: Mode
  allow: Array<string>
  deny: Array<string>
  extensions: Array<string>
}

export type NetPolicy = {
  mode: Mode
  public: boolean
  allow: Array<string>
  deny: Array<string>
  proxy: boolean
  transport: Transport
}

type Verdict = { refusal: string } | { guard: boolean; proxy: boolean }

/**
 * What a harness enforces, after the sets of a `security` config are merged for one kind of run.
 * `folders` are always readable, such as the git checkout a managed agent made.
 */
export type HarnessOptions = {
  root: string
  read: ReadPolicy
  net: NetPolicy
  folders?: Array<string>
  /**
   * URLs that are requested without the address check, such as the input of a restricted run.
   */
  urls?: Array<string>
}

function foldRead({ policy, value }: { policy: ReadPolicy; value: SecurityRead | undefined }): ReadPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  const { allow, deny = [], extensions = [] } = Array.isArray(value) ? { allow: value } : value

  return {
    // An object that only adds deny rules keeps "any folder".
    mode: policy.mode === 'all' && !allow ? 'all' : 'list',
    allow: [...policy.allow, ...(allow ?? [])],
    deny: [...policy.deny, ...deny],
    extensions: [...policy.extensions, ...extensions.map((extension) => extension.toLowerCase())],
  }
}

// A list means only those hosts and `false` means none, which a later object without `public` keeps.
function publicOf(policy: NetPolicy): boolean {
  if (policy.mode === 'none') return false
  return policy.mode === 'all' || policy.public
}

function foldNet({ policy, value }: { policy: NetPolicy; value: SecurityNet | undefined }): NetPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  if (Array.isArray(value)) return { ...policy, mode: 'list', public: false, allow: [...policy.allow, ...value] }
  return mergeNet({ policy, value })
}

function mergeNet({ policy, value }: { policy: NetPolicy; value: Exclude<SecurityNet, boolean | Array<string>> }): NetPolicy {
  // An object that only adds deny rules, a proxy or a transport keeps "any host".
  const open = policy.mode === 'all' && !value.allow && value.public === undefined

  return {
    mode: open ? 'all' : 'list',
    public: value.public ?? publicOf(policy),
    allow: [...policy.allow, ...(value.allow ?? [])],
    deny: [...policy.deny, ...(value.deny ?? [])],
    proxy: value.proxy ?? policy.proxy,
    transport: value.transport ?? policy.transport,
  }
}

// The URL parser reads `C:/spec.yaml` as a URL with the scheme `c:`.
function isLocalInput(input: string): boolean {
  const kind = getInputKind(input)
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

function denyOf(value: SecurityRead | SecurityNet | undefined): Array<string> {
  return typeof value === 'object' && !Array.isArray(value) ? (value.deny ?? []) : []
}

// What of a `net` value can only close a run: `false`, its deny list, and `public: false`, which a list implies.
function narrowNet(value: SecurityNet | undefined): SecurityNet {
  if (value === false) return false
  const closed = Array.isArray(value) || (typeof value === 'object' && value.public === false)
  return closed ? { public: false, deny: denyOf(value) } : { deny: denyOf(value) }
}

function narrowOnly(set: SecuritySet | undefined): SecuritySet {
  return { read: set?.read === false ? false : { deny: denyOf(set?.read) }, net: narrowNet(set?.net) }
}

// A shared kind takes only the rules of the config's `default` that close it, so a wide default never opens it.
// A restricted run takes only the closing rules of the whole config.
function levelsOf({ security, kind, restricted }: { security: Security; kind: SecurityKind; restricted: boolean }): Array<SecuritySet | undefined> {
  const builtIn: Security = defaultSecurity
  const own = restricted || SHARED_KINDS.has(kind) ? narrowOnly(security.default) : security.default

  return [builtIn.default, own, builtIn[kind], restricted ? narrowOnly(security[kind]) : security[kind]]
}

// Only a closed `{a,b}` is an alternation, so a lone brace in a folder name stays a literal.
function globSource(glob: string): string {
  return glob.replace(/\{([^{}/]*)\}|\*\*\/|\*\*|[*?]|[.+^$(){}|[\]\\]/g, (token, group?: string) => {
    if (group !== undefined) return `(?:${group.split(',').map(globSource).join('|')})`
    return GLOB_TOKENS[token] ?? `\\${token}`
  })
}

function globToRegExp(glob: string): RegExp {
  return new RegExp(`^${globSource(glob)}$`)
}

function isGlob(pattern: string): boolean {
  return /[*?]|\{[^{}/]*\}/.test(pattern)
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

function portOf(url: URL): string {
  return url.port || (url.protocol === 'https:' ? '443' : '80')
}

// `host`, `host:port`, `[v6]:port` or a bare IPv6 address, whose colons are not a port.
function splitHost(pattern: string): { name: string; port?: string } {
  const [, bracketed, name = pattern, port] = /^(?:\[(.+)\]|([^:]*))(?::(\d+))?$/.exec(pattern) ?? []
  const address = bracketed ?? name
  // The URL parser writes an IPv6 address in its short form, so the pattern gets the same form.
  return { name: net.isIPv6(address) ? hostOf(new URL(`http://[${address}]`)) : address, port }
}

function matchesHost({ pattern, url }: { pattern: string; url: URL }): boolean {
  const { name, port } = splitHost(pattern.toLowerCase())
  if (port && port !== portOf(url)) return false
  const host = hostOf(url)
  if (name.startsWith('*.')) return host.endsWith(name.slice(1))
  return host === name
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

function hasProxy(url: URL): boolean {
  const env = host.env()
  const names = url.protocol === 'https:' ? ['HTTPS_PROXY', 'https_proxy'] : ['HTTP_PROXY', 'http_proxy']
  return names.some((name) => Boolean(env[name]))
}

// A host on NO_PROXY gets a direct connection, as `example.com`, `.example.com`, `host:port` or `*`.
function bypassesProxy(url: URL): boolean {
  const env = host.env()
  const entries = (env['NO_PROXY'] || env['no_proxy'] || '').split(',').map((entry) => entry.trim().replace(/^\*?\./, ''))

  return entries.some((entry) => entry === '*' || (entry !== '' && [entry, `*.${entry}`].some((pattern) => matchesHost({ pattern, url }))))
}

function usesProxy(url: URL): boolean {
  return hasProxy(url) && !bypassesProxy(url)
}

// Without the fragment, which is never sent.
function requestOf(url: string | URL): string {
  const { href, hash } = new URL(url)
  return hash ? href.slice(0, -hash.length) : href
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
  const problem = (() => {
    if (hop === MAX_REDIRECTS) return `Stopped after ${MAX_REDIRECTS} redirects at ${display(url)}`
    if (url.protocol === 'https:' && next.protocol === 'http:') return `Refused a redirect from https to http: ${display(next)}`
    return undefined
  })()
  if (!problem) return next
  void response.body?.cancel()
  throw new Error(problem)
}

function shapeRefusal(url: URL): string | undefined {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return `only http and https URLs are fetched, not ${url.protocol}`
  if (url.username || url.password) return 'the URL holds credentials'
  return undefined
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
  readonly #options: HarnessOptions
  readonly #root: string
  readonly #read: ReadPolicy
  readonly #net: NetPolicy
  readonly #folders: Array<string>
  readonly #urls: Array<string>
  readonly #publicLookup = createPublicLookup()

  constructor(options: HarnessOptions) {
    const { root, read: readPolicy, net: netPolicy, folders = [] } = options
    if (netPolicy.mode === 'list' && netPolicy.public && !netPolicy.proxy && !netPolicy.transport.guarded) {
      throw new Error(
        'This run only reaches public hosts, which needs a transport that opens its socket with `lookup`. Set `guarded: true` on the transport once it does, or use `nodeTransport`.',
      )
    }
    this.#options = options
    this.#root = root
    this.#read = readPolicy
    this.#net = netPolicy
    this.#folders = folders
    this.#urls = options.urls ?? []
  }

  /**
   * A copy of this harness that may also read `folder`, such as a git checkout Kubb made for the input.
   */
  withFolder(folder: string): Harness {
    return new Harness({ ...this.#options, folders: [...this.#folders, folder] })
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
    if (mode === 'all') return undefined
    if ([resolved, real].some((file) => !extensions.includes(path.extname(file).toLowerCase()))) {
      return `a \`$ref\` file must end in ${extensions.join(', ')}`
    }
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

  #denial(url: URL): string | undefined {
    const shape = shapeRefusal(url)
    if (shape) return shape
    if (this.#net.mode === 'none') return 'this run has no network access'
    const denied = this.#net.deny.find((pattern) => matchesHost({ pattern, url }))
    return denied && `the host matches the deny pattern \`${denied}\``
  }

  #trusts(url: URL): boolean {
    return this.#urls.includes(requestOf(url)) || this.#net.allow.some((pattern) => matchesHost({ pattern, url }))
  }

  #decide(url: URL): Verdict {
    const { mode, proxy } = this.#net
    const denial = this.#denial(url)
    if (denial) return { refusal: denial }
    // Without a proxy in the environment, or for a host on NO_PROXY, the connection is direct and the address check stays on.
    const viaProxy = proxy && usesProxy(url)
    if (mode === 'all' || this.#trusts(url)) return { guard: false, proxy: viaProxy }
    if (!this.#net.public) return { refusal: 'the host is not in `net.allow`' }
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
    return URL.canParse(url) && !('refusal' in this.#decide(new URL(url)))
  }

  async #request({ url, hop, headers, signal }: { url: URL; hop: number; headers: Headers; signal: AbortSignal }): Promise<Response> {
    const help = 'To allow the host, add it to `net.allow` of the `security` set for this run.'
    const verdict = this.#decide(url)
    if ('refusal' in verdict) return refuse({ target: display(url), reason: verdict.refusal, help })

    const { transport } = this.#net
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
   * It stops after 60 seconds. Throws `KUBB_REF_REFUSED` for a host the rules do not allow.
   */
  async fetch(url: string | URL, { headers, signal }: { headers?: HeadersInit; signal?: AbortSignal } = {}): Promise<Response> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)

    return this.#request({ url: new URL(url), hop: 0, headers: new Headers(headers), signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  }
}

// What the config's own `input` opens. A restricted run trusts the input URL alone, since another party may write its `$ref`s.
function trustedInput({ root, input, restricted }: { root: string; input: Input | undefined; restricted: boolean }) {
  if (typeof input !== 'string') return { folders: [], hosts: [], urls: [] }
  if (isLocalInput(input)) return { folders: [path.dirname(path.resolve(root, input))], hosts: [], urls: [] }
  if (!/^https?:\/\//i.test(input) || !URL.canParse(input)) return { folders: [], hosts: [], urls: [] }
  const url = new URL(input)
  if (restricted) return { folders: [], hosts: [], urls: [requestOf(url)] }
  return { folders: [], hosts: [`${url.hostname}:${portOf(url)}`], urls: [] }
}

/**
 * Builds the harness for one run: the built-in set for `kind`, with the sets of `security` added.
 * `input` is the input the config itself names, which is trusted: the folder of a local file is readable
 * wherever local files are, and the origin of a URL is allowed. `checkoutDir` is always readable.
 * With `restricted`, the config can only close the run further, for a host that has not been granted more,
 * and only the input URL itself is trusted.
 */
export function createHarness(
  { root, input, security = {} }: { root: string; input?: Input; security?: Security },
  { kind, checkoutDir, restricted = false }: { kind: SecurityKind; checkoutDir?: string; restricted?: boolean },
): Harness {
  const levels = levelsOf({ security, kind, restricted })
  const readPolicy = levels.reduce<ReadPolicy>((policy, set) => foldRead({ policy, value: set?.read }), { mode: 'none', allow: [], deny: [], extensions: [] })
  const netPolicy = levels.reduce<NetPolicy>((policy, set) => foldNet({ policy, value: set?.net }), {
    mode: 'none',
    public: true,
    allow: [],
    deny: [],
    proxy: false,
    transport: nodeTransport,
  })
  const trusted = trustedInput({ root, input, restricted })

  return new Harness({
    root,
    read: readPolicy.mode === 'none' ? readPolicy : { ...readPolicy, allow: [...readPolicy.allow, ...trusted.folders] },
    net: { ...netPolicy, allow: [...netPolicy.allow, ...trusted.hosts] },
    folders: checkoutDir ? [checkoutDir] : [],
    urls: trusted.urls,
  })
}

// Freed with the `security` object of the config, so a long-running host does not keep old harnesses.
const harnesses = memo.create<Security, Map<string, Harness>>({ weak: true })

/**
 * The harness of a run: the one its host passed, or one built from the config's own `security`.
 * `undefined` when neither is set, which reads every file and host as before.
 */
export function resolveHarness({ config, harness }: { config: { root?: string; input?: Input; security?: Security }; harness?: Harness }): Harness | undefined {
  const { security, input } = config
  if (harness || !security) return harness
  const root = path.resolve(config.root || host.cwd())
  const kind = isCIEnvironment() ? 'ci' : 'cli'
  // One harness per config, so an adapter that caches a parse by its harness reuses it.
  const key = [root, kind, typeof input === 'string' ? input : ''].join('\0')
  const built = memo(harnesses, security, () => memo.create<string, Harness>())

  return memo(built, key, () => createHarness({ root, input, security }, { kind }))
}
