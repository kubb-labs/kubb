import dns from 'node:dns'
import { realpath } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { createPublicLookup, download, isNotPublicAddressError, isPathInside, isPublicAddress, read } from '@internals/utils'
import { Diagnostics, type Harness } from '@kubb/core'
import { isSecretFile } from './secretFiles.ts'

const EXTENSIONS = ['.json', '.yaml', '.yml', '.md']
const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
// The cap for an adapter that sets no deadline. The built-in ones stop earlier.
const TIMEOUT_MS = 60_000

/**
 * `folders` are the ones a `$ref` file may sit in. `hosts` are `host:port` pairs the run reaches even when they are
 * not public, written as `hostKey` writes them.
 */
export type HarnessOptions = {
  root: string
  folders?: ReadonlyArray<string>
  hosts?: ReadonlyArray<string>
}

type Refusal = { target: string; reason: string; help: string; cause?: unknown }

// Without the query string and credentials, which may hold a token.
function display(url: URL): string {
  return `${url.origin}${url.pathname}`
}

function refuse({ target, reason, help, cause }: Refusal): never {
  throw new Diagnostics.Error({
    code: Diagnostics.code.accessRefused,
    severity: 'error',
    message: `Refused ${target}: ${reason}.`,
    help,
    location: { kind: 'config' },
    cause: cause instanceof Error ? cause : undefined,
  })
}

function refuseUrl({ url, reason, cause }: { url: URL; reason: string; cause?: unknown }): never {
  return refuse({ target: display(url), reason, help: 'Inline the schema, or serve it from a public URL without credentials.', cause })
}

function hostOf(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
}

/**
 * The host and port of `url`, with the default port filled in, as `hosts` of a harness lists them.
 */
export function hostKey(url: URL): string {
  return `${hostOf(url)}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`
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

class RunnerHarness implements Harness {
  readonly #root: string
  readonly #folders: ReadonlyArray<string>
  readonly #hosts: ReadonlyArray<string>
  readonly #publicLookup = createPublicLookup()

  constructor({ root, folders = [], hosts = [] }: HarnessOptions) {
    this.#root = root
    this.#folders = folders
    this.#hosts = hosts
  }

  withFolder(folder: string): Harness {
    return new RunnerHarness({ root: this.#root, folders: [...this.#folders, folder], hosts: this.#hosts })
  }

  async #isReadable(file: string): Promise<boolean> {
    const folders = await Promise.all(this.#folders.map((folder) => realpath(folder).catch(() => folder)))

    return [...this.#folders, ...folders].some((folder) => isPathInside(file, folder))
  }

  // Both paths are checked, so neither a link nor its target can hide a secret file.
  async #readRefusal({ resolved, real }: { resolved: string; real: string }): Promise<string | undefined> {
    const files = [resolved, real]
    if (files.some(isSecretFile)) return 'it is a secret file'
    if (files.some((file) => !EXTENSIONS.includes(path.extname(file).toLowerCase()))) return `a \`$ref\` file must end in ${EXTENSIONS.join(', ')}`

    // The real path decides, so a link inside an allowed folder cannot point outside it.
    return (await this.#isReadable(real)) ? undefined : 'it is outside the folders this runner may read'
  }

  async read(file: string): Promise<string> {
    const resolved = path.resolve(this.#root, file)
    const real = await realpath(resolved).catch(() => resolved)
    const reason = await this.#readRefusal({ resolved, real })
    if (reason) {
      return refuse({
        target: `the local file ${resolved}`,
        reason,
        help: 'Inline the schema, or serve it from a public URL. On a self-hosted runner, you can also move the file inside the project.',
      })
    }

    return read(real)
  }

  #isTrusted(url: URL): boolean {
    return this.#hosts.includes(hostKey(url))
  }

  // What the URL alone tells. A hostname is checked again when it resolves.
  #hostRefusal(url: URL): string | undefined {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return `only http and https URLs are fetched, not ${url.protocol}`
    if (this.#isTrusted(url)) return undefined
    const name = hostOf(url)

    return net.isIP(name) && !isPublicAddress(name) ? 'the host is not a public address' : undefined
  }

  allows(url: string | URL): boolean {
    return URL.canParse(url) && !this.#hostRefusal(new URL(url))
  }

  async #request({ url, hop, signal }: { url: URL; hop: number; signal: AbortSignal }): Promise<Response> {
    const reason = url.username || url.password ? 'the URL holds credentials' : this.#hostRefusal(url)
    if (reason) return refuseUrl({ url, reason })

    const lookup = this.#isTrusted(url) ? plainLookup : this.#publicLookup
    const response = await download({ url, signal, lookup }).catch((error: unknown) => {
      if (isNotPublicAddressError(error)) return refuseUrl({ url, reason: 'the host is not a public address', cause: error })
      throw error
    })
    const next = redirectOf({ url, response, hop })
    if (!next) return response
    await response.body?.cancel()

    return this.#request({ url: next, hop: hop + 1, signal })
  }

  async fetch(url: string | URL, { signal }: { signal?: AbortSignal } = {}): Promise<Response> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)

    return this.#request({ url: new URL(url), hop: 0, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  }
}

/**
 * Builds the harness of a runner: `$ref` files inside `folders` that are not secret files, and public hosts. It follows
 * up to 5 redirects and checks each one. A request stops after 60 seconds.
 *
 * @example
 * ```ts
 * const harness = createHarness({ root, folders: [root] })
 * const schema = await harness.read('./schemas/Pet.yaml')
 * ```
 */
export function createHarness(options: HarnessOptions): Harness {
  return new RunnerHarness(options)
}
