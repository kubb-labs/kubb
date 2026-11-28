import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { Readable, Transform } from 'node:stream'
import { isPublicAddress } from './publicAddress.ts'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const NO_BODY = new Set([204, 205, 304])
// How long one call may take in total, redirects and the body included.
const TIMEOUT_MS = 60_000
// How long the connection may stay silent before the call fails.
const IDLE_TIMEOUT_MS = 30_000
// The largest body the fetch reads.
const MAX_BYTES = 50 * 1024 * 1024

/**
 * Options for {@link createPublicFetch}.
 */
export type PublicFetchOptions = {
  /**
   * The addresses the fetch refuses. Defaults to the ranges {@link isPublicAddress} refuses.
   */
  blocked?: net.BlockList
}

class NotPublicAddressError extends Error {
  override name = 'NotPublicAddressError'

  constructor(host: string) {
    super(`${host} is not a public address, so Kubb does not fetch from it`)
  }
}

/**
 * Whether `error`, or an error on its `cause` chain, is the refusal of a {@link createPublicFetch} fetch
 * to reach a host that is not public.
 */
export function isNotPublicAddressError(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current.name === 'NotPublicAddressError') return true
  }
  return false
}

function createLookup(blocked?: net.BlockList): net.LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0)
      const found = addresses as Array<dns.LookupAddress>
      // One private answer is enough to refuse, so a name cannot mix a public and a private record.
      if (!found.length || found.some(({ address }) => !isPublicAddress(address, blocked))) return callback(new NotPublicAddressError(hostname), '', 0)
      return options.all ? callback(null, found) : callback(null, found[0]!.address, found[0]!.family)
    })
  }
}

/**
 * One GET request to one URL, from the connection to the end of its body.
 */
class Download {
  readonly #url: URL
  readonly #blocked: net.BlockList | undefined
  readonly #signal: AbortSignal
  #req: http.ClientRequest | undefined
  // Set once the headers arrived. From then on a failure errors the body instead of the request.
  #body: Transform | undefined

  constructor({ url, blocked, signal }: { url: URL; blocked?: net.BlockList; signal: AbortSignal }) {
    this.#url = url
    this.#blocked = blocked
    this.#signal = signal
  }

  // Not the `signal` option of `http.request`, or `req.destroy`, once the headers arrived: both drop
  // the rest of the body without an error, so a body cut off by a timeout would read as complete.
  #fail(error: Error): void {
    if (this.#body) this.#body.destroy(error)
    else this.#req?.destroy(error)
  }

  // An arrow, so the same function is added to and removed from the signal.
  readonly #abort = (): void => this.#fail(this.#signal.reason)

  /** Sends the request and resolves with the response once its headers arrived. */
  start(): Promise<Response> {
    const url = this.#url
    const signal = this.#signal
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return Promise.reject(new Error(`Only http and https URLs are fetched, not ${url.protocol}`))
    // An IP literal skips the lookup below, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (net.isIP(host) && !isPublicAddress(host, this.#blocked)) return Promise.reject(new NotPublicAddressError(host))
    if (signal.aborted) return Promise.reject(signal.reason)

    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', this.#abort, { once: true })

      const send = url.protocol === 'https:' ? https.request : http.request
      // `lookup` runs for the connection itself, so a name that changes its answer after a check cannot reach a blocked address.
      const req = send(url, { method: 'GET', lookup: createLookup(this.#blocked), headers: { 'accept-encoding': 'identity' } }, (res) => {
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
        // A body that hits the limit, fails, or is canceled closes the upstream response too, so its socket stops reading.
        limit.on('close', () => {
          signal.removeEventListener('abort', this.#abort)
          res.destroy()
        })
        if (NO_BODY.has(res.statusCode ?? 0)) {
          // Nothing reads a body for these statuses, so close it now instead of leaving the response open until a timeout.
          limit.destroy()
          resolve(new Response(null, { status: res.statusCode, statusText: res.statusMessage, headers }))
          return
        }
        res.pipe(limit)
        resolve(new Response(Readable.toWeb(limit) as unknown as ReadableStream, { status: res.statusCode, statusText: res.statusMessage, headers }))
      })
      this.#req = req
      // The socket timeout also covers the body, so a host that sends its headers and then stalls fails too.
      req.setTimeout(IDLE_TIMEOUT_MS, () => this.#fail(new Error(`${url.host} sent nothing for ${IDLE_TIMEOUT_MS / 1000} seconds`)))
      req.on('error', (error) => {
        signal.removeEventListener('abort', this.#abort)
        reject(error)
      })
      req.end()
    })
  }
}

/**
 * A `fetch` that only reaches public addresses. {@link createPublicFetch} hands out its `fetch`.
 */
class PublicFetch {
  readonly #blocked: net.BlockList | undefined

  constructor({ blocked }: PublicFetchOptions = {}) {
    this.#blocked = blocked
  }

  /** The `fetch` itself, an arrow so it keeps working when passed around on its own. */
  readonly fetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new TypeError('The public-only fetch takes a URL, not a Request')
    if (init?.method && init.method.toUpperCase() !== 'GET') throw new TypeError('The public-only fetch only sends GET requests')

    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
    let url = new URL(input)
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await new Download({ url, blocked: this.#blocked, signal }).start()
      const location = response.headers.get('location')
      if (!REDIRECTS.has(response.status) || !location) return response
      await response.body?.cancel()
      const next = new URL(location, url)
      if (url.protocol === 'https:' && next.protocol === 'http:') throw new Error(`Refused a redirect from https to http: ${next.href}`)
      url = next
    }
    throw new Error(`Stopped after ${MAX_REDIRECTS} redirects from ${String(input)}`)
  }
}

/**
 * Builds a `fetch` that only reaches public addresses. It checks the address the connection uses,
 * so a name that answers with a public address first and a private one later cannot reach the
 * private one. It follows redirects itself, checks every hop, and refuses a redirect from https to
 * http. It takes GET requests by URL only, since that is all a spec load needs.
 *
 * One call fails after 60 seconds in total, or after 30 seconds without data. A body larger than
 * 50 MB fails and closes the connection. A refused host fails with an error that
 * {@link isNotPublicAddressError} recognizes.
 *
 * It connects directly and does not use HTTP_PROXY or HTTPS_PROXY.
 *
 * @example
 * ```ts
 * const response = await createPublicFetch()('https://petstore3.swagger.io/api/v3/openapi.json')
 * ```
 */
export function createPublicFetch(options: PublicFetchOptions = {}): typeof fetch {
  return new PublicFetch(options).fetch as typeof fetch
}
