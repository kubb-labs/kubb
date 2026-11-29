import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import process from 'node:process'
import { Readable, Transform } from 'node:stream'
import { toError } from './errors.ts'
import { isPublicAddress } from './publicAddress.ts'

const NO_BODY = new Set([204, 205, 304])
const IDLE_TIMEOUT_MS = 30_000
const MAX_BYTES = 50 * 1024 * 1024

class NotPublicAddressError extends Error {
  override name = 'NotPublicAddressError'

  constructor(host: string) {
    super(`${host} is not a public address, so Kubb does not fetch from it`)
  }
}

/**
 * Whether `error`, or an error on its `cause` chain, is a refusal of a host that is not public.
 * It checks the `name`, since each package bundles its own copy of this module.
 */
export function isNotPublicAddressError(error: unknown): boolean {
  let current = error
  for (let depth = 0; depth < 16 && typeof current === 'object' && current !== null; depth++) {
    if ((current as { name?: unknown }).name === 'NotPublicAddressError') return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

/**
 * A DNS lookup for `http.request` that fails when a name has no address or any address that is not public.
 * It runs for the connection itself, so a host cannot switch to a private address after a check.
 */
export function createPublicLookup(blocked?: net.BlockList): net.LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0)
      const found = addresses as Array<dns.LookupAddress>
      // One private answer is enough to refuse, so a name cannot mix a public and a private record.
      const [first] = found
      if (!first || found.some(({ address }) => !isPublicAddress(address, blocked))) return callback(new NotPublicAddressError(hostname), '', 0)
      return options.all ? callback(null, found) : callback(null, first.address, first.family)
    })
  }
}

// An agent reads `proxyEnv` in Node 22.21 and later 22 releases, and from 24.5 on. An older agent ignores it and connects directly.
// Bun reads it too, checked on 1.4.4.
function supportsProxyAgent(): boolean {
  const bun = process.versions['bun']
  const [major = 0, minor = 0] = (bun ?? process.versions.node).split('.').map(Number)
  if (bun) return major > 1 || (major === 1 && minor >= 4)
  return (major === 22 && minor >= 21) || (major === 24 && minor >= 5) || major > 24
}

/**
 * `lookup` resolves the host, and replaces the public-only lookup and the check of an IP address in the URL.
 * With `proxy`, the request goes through HTTP_PROXY or HTTPS_PROXY and `lookup` resolves the proxy.
 */
export type DownloadOptions = {
  url: URL
  signal: AbortSignal
  blocked?: net.BlockList
  lookup?: net.LookupFunction
  headers?: Headers
  proxy?: boolean
}

class Download {
  readonly #url: URL
  readonly #blocked: net.BlockList | undefined
  readonly #signal: AbortSignal
  readonly #lookup: net.LookupFunction | undefined
  readonly #headers: Headers | undefined
  readonly #proxy: boolean
  #req: http.ClientRequest | undefined
  #body: Transform | undefined

  constructor({ url, blocked, signal, lookup, headers, proxy = false }: DownloadOptions) {
    this.#url = url
    this.#blocked = blocked
    this.#signal = signal
    this.#lookup = lookup
    this.#headers = headers
    this.#proxy = proxy
  }

  // After the headers, `req.destroy` and the `signal` option drop the body silently, so a cut body would read as complete.
  #fail(error: Error): void {
    const target = this.#body ?? this.#req
    target?.destroy(error)
  }

  readonly #abort = (): void => this.#fail(this.#signal.reason)

  start(): Promise<Response> {
    const url = this.#url
    const signal = this.#signal
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return Promise.reject(new Error(`Only http and https URLs are fetched, not ${url.protocol}`))
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (!this.#lookup && net.isIP(host) && !isPublicAddress(host, this.#blocked)) return Promise.reject(new NotPublicAddressError(host))
    if (this.#proxy && !supportsProxyAgent()) {
      return Promise.reject(
        new Error(`This runtime cannot send a request through a proxy. Use Node 22.21, Node 24.5, Bun 1.4, or later, or turn \`net.proxy\` off.`),
      )
    }
    if (signal.aborted) return Promise.reject(signal.reason)

    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', this.#abort, { once: true })
      const settle = (error: Error) => {
        signal.removeEventListener('abort', this.#abort)
        reject(error)
      }

      // `http.request` throws at once for a header it rejects.
      try {
        const secure = url.protocol === 'https:'
        const send = secure ? https.request : http.request
        // `agent: false` keeps an env proxy (NODE_USE_ENV_PROXY) from connecting instead and skipping the lookup.
        // `proxyEnv` is in Node 22.21 and later, and not yet in its types.
        // Without NO_PROXY, so a host on that list cannot get a direct connection that skips the proxy.
        const proxyOptions: http.AgentOptions & { proxyEnv: NodeJS.ProcessEnv } = { proxyEnv: { ...process.env, NO_PROXY: '', no_proxy: '' } }
        const agent = this.#proxy ? new (secure ? https.Agent : http.Agent)(proxyOptions) : false
        const lookup = this.#lookup ?? createPublicLookup(this.#blocked)
        const headers = { ...Object.fromEntries(this.#headers ?? []), 'accept-encoding': 'identity' }
        const req = send(url, { method: 'GET', agent, lookup, headers }, (res) => {
          const status = res.statusCode ?? 0
          // `new Response` throws for these, outside this promise.
          if (status < 200 || status > 599) {
            res.destroy()
            return settle(new Error(`${url.host} answered with HTTP ${status}, which Kubb does not support`))
          }
          resolve(this.#respond(res))
        })
        this.#req = req
        req.setTimeout(IDLE_TIMEOUT_MS, () => this.#fail(new Error(`${url.host} sent nothing for ${IDLE_TIMEOUT_MS / 1000} seconds`)))
        req.on('upgrade', (_res, socket) => {
          socket.destroy()
          settle(new Error(`${url.host} switched protocols, which Kubb does not support`))
        })
        req.on('error', settle)
        // Without it, a connection that closes before a response never settles.
        req.on('close', () => {
          if (!this.#body) settle(new Error(`${url.host} closed the connection before it answered`))
        })
        req.end()
      } catch (error) {
        settle(toError(error))
      }
    })
  }

  #respond(res: http.IncomingMessage): Response {
    const headers = new Headers()
    for (const [key, value] of Object.entries(res.headers)) {
      for (const item of [value].flat()) if (item !== undefined) headers.append(key, item)
    }
    let total = 0
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        total += chunk.length
        done(total > MAX_BYTES ? new Error('The response is larger than 50 MB') : null, chunk)
      },
    })
    this.#body = limit
    res.on('error', (error) => limit.destroy(error))
    limit.on('close', () => {
      this.#signal.removeEventListener('abort', this.#abort)
      res.destroy()
    })
    const init = { status: res.statusCode, statusText: res.statusMessage, headers }
    if (NO_BODY.has(res.statusCode ?? 0)) {
      limit.destroy()
      return new Response(null, init)
    }
    res.pipe(limit)
    return new Response(Readable.toWeb(limit) as unknown as ReadableStream, init)
  }
}

/**
 * Sends one GET request and answers with whatever the server returns, a redirect included.
 * It stops after 30 seconds without data or 50 MB.
 */
export function download(options: DownloadOptions): Promise<Response> {
  return new Download(options).start()
}
