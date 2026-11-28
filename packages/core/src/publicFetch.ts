import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { Readable, Transform } from 'node:stream'
import { isPublicAddress } from './publicAddress.ts'

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const NO_BODY = new Set([204, 205, 304])

/**
 * Options for {@link createPublicFetch}.
 */
export type PublicFetchOptions = {
  /**
   * The addresses the fetch refuses. Defaults to the ranges {@link isPublicAddress} refuses.
   */
  blocked?: net.BlockList
}

/**
 * The limits of {@link createPublicFetch}, lowered by tests. Not exported from `@kubb/core`.
 *
 * @internal
 */
export type PublicFetchLimits = PublicFetchOptions & {
  /** How long one call may take in total, redirects and the body included. */
  timeoutMs?: number
  /** How long the connection may stay silent before the call fails. */
  idleTimeoutMs?: number
  /** The largest body the fetch reads. */
  maxBytes?: number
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

type RequestOptions = { url: URL; blocked?: net.BlockList; signal: AbortSignal; idleTimeoutMs: number; maxBytes: number }

function request({ url, blocked, signal, idleTimeoutMs, maxBytes }: RequestOptions): Promise<Response> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return Promise.reject(new Error(`Only http and https URLs are fetched, not ${url.protocol}`))
  // An IP literal skips the lookup below, so it is checked here.
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host) && !isPublicAddress(host, blocked)) return Promise.reject(new NotPublicAddressError(host))
  if (signal.aborted) return Promise.reject(signal.reason)

  return new Promise((resolve, reject) => {
    // Set once the headers arrived. From then on a failure errors the body instead of the request.
    let body: Transform | undefined
    // Not the `signal` option of `http.request`, or `req.destroy`, once the headers arrived: both drop
    // the rest of the body without an error, so a body cut off by a timeout would read as complete.
    const fail = (error: unknown) => (body ? body.destroy(error as Error) : req.destroy(error as Error))
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort, { once: true })

    const send = url.protocol === 'https:' ? https.request : http.request
    // `lookup` runs for the connection itself, so a name that changes its answer after a check cannot reach a blocked address.
    const req = send(url, { method: 'GET', lookup: createLookup(blocked), headers: { 'accept-encoding': 'identity' } }, (res) => {
      const headers = new Headers()
      for (const [key, value] of Object.entries(res.headers)) {
        for (const item of [value].flat()) if (item !== undefined) headers.append(key, item)
      }
      let total = 0
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          total += chunk.length
          done(total > maxBytes ? new Error(`The response is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`) : null, chunk)
        },
      })
      body = limit
      res.on('error', (error) => limit.destroy(error))
      // A body that hits the limit, fails, or is canceled closes the upstream response too, so its socket stops reading.
      limit.on('close', () => {
        signal.removeEventListener('abort', abort)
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
    // The socket timeout also covers the body, so a host that sends its headers and then stalls fails too.
    req.setTimeout(idleTimeoutMs, () => fail(new Error(`${url.host} sent nothing for ${idleTimeoutMs / 1000} seconds`)))
    req.on('error', (error) => {
      signal.removeEventListener('abort', abort)
      reject(error)
    })
    req.end()
  })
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
export function createPublicFetch({ blocked }: PublicFetchOptions = {}): typeof fetch {
  return createLimitedPublicFetch({ blocked })
}

/**
 * {@link createPublicFetch} with its limits as options, so a test can lower them. Not exported from `@kubb/core`.
 *
 * @internal
 */
export function createLimitedPublicFetch({
  blocked,
  timeoutMs = 60_000,
  idleTimeoutMs = 30_000,
  maxBytes = 50 * 1024 * 1024,
}: PublicFetchLimits = {}): typeof fetch {
  const publicFetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new TypeError('The public-only fetch takes a URL, not a Request')
    if (init?.method && init.method.toUpperCase() !== 'GET') throw new TypeError('The public-only fetch only sends GET requests')

    const timeout = AbortSignal.timeout(timeoutMs)
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
    let url = new URL(input)
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await request({ url, blocked, signal, idleTimeoutMs, maxBytes })
      const location = response.headers.get('location')
      if (!REDIRECTS.has(response.status) || !location) return response
      await response.body?.cancel()
      const next = new URL(location, url)
      if (url.protocol === 'https:' && next.protocol === 'http:') throw new Error(`Refused a redirect from https to http: ${next.href}`)
      url = next
    }
    throw new Error(`Stopped after ${MAX_REDIRECTS} redirects from ${String(input)}`)
  }
  return publicFetch as typeof fetch
}
