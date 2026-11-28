import { EventEmitter } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLimitedPublicFetch, createPublicFetch, isNotPublicAddressError } from './publicFetch.ts'

const servers: Array<http.Server> = []

async function serve(host: string, handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  return `http://${host}:${(server.address() as AddressInfo).port}`
}

// Only 127.0.0.2 is blocked, so two loopback servers play a public host and a private one.
const onlySecond = new net.BlockList()
onlySecond.addAddress('127.0.0.2', 'ipv4')

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }),
  )
})

describe('createPublicFetch', () => {
  it('returns the body of an allowed host', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.end('openapi: 3.1.0'))

    const response = await createPublicFetch({ blocked: onlySecond })(url)

    expect(response.status).toBe(200)
    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('refuses a redirect to a blocked address', async () => {
    const blocked = await serve('127.0.0.2', (_req, res) => res.end('secret'))
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(302, { location: blocked }).end())

    const error = await createPublicFetch({ blocked: onlySecond })(url).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: expect.stringContaining('not a public address') })
    expect(isNotPublicAddressError(new Error('wrapped', { cause: error }))).toBe(true)
  })

  it('refuses an IP literal and a name that resolves to a private address', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.end('secret'))

    await expect(createPublicFetch()(url)).rejects.toThrow('not a public address')
    await expect(createPublicFetch()(url.replace('127.0.0.1', 'localhost'))).rejects.toThrow('not a public address')
  })

  it('refuses other schemes, methods, and request objects', async () => {
    const fetchPublic = createPublicFetch()

    await expect(fetchPublic('file:///etc/passwd')).rejects.toThrow('http and https')
    await expect(fetchPublic('https://example.com', { method: 'POST' })).rejects.toThrow('GET')
    await expect(fetchPublic(new Request('https://example.com'))).rejects.toThrow('not a Request')
  })

  it('stops following redirects after a few hops', async () => {
    const url = await serve('127.0.0.1', (req, res) => res.writeHead(302, { location: req.url ?? '/' }).end())

    await expect(createPublicFetch({ blocked: onlySecond })(url)).rejects.toThrow('redirects')
  })

  it('refuses a redirect from https to http', async () => {
    const reached = vi.fn()
    const target = await serve('127.0.0.1', (_req, res) => {
      reached()
      res.end('openapi: 3.1.0')
    })
    // A stand-in for an https server that redirects to plain http.
    using _httpsSpy = vi.spyOn(https, 'request').mockImplementation(((_url: URL, _options: unknown, callback: (res: http.IncomingMessage) => void) => {
      const req = Object.assign(new EventEmitter(), { setTimeout: () => req, destroy: () => req, end: () => callback(response) })
      const response = Object.assign(Readable.from([]), {
        statusCode: 302,
        statusMessage: 'Found',
        headers: { location: target },
      }) as unknown as http.IncomingMessage
      return req
    }) as unknown as typeof https.request)

    await expect(createPublicFetch({ blocked: onlySecond })('https://specs.example.com/openapi.yaml')).rejects.toThrow('from https to http')
    expect(reached).not.toHaveBeenCalled()
  })

  it('fails a body that stalls after the headers', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(200).write('openapi: '))

    const response = await createLimitedPublicFetch({ blocked: onlySecond, idleTimeoutMs: 50 })(url)

    await expect(response.text()).rejects.toThrow('sent nothing')
  })

  it('fails a body that trickles past the total timeout', async () => {
    const url = await serve('127.0.0.1', (_req, res) => {
      res.writeHead(200)
      const timer = setInterval(() => res.write(' '), 10)
      res.on('close', () => clearInterval(timer))
    })

    const response = await createLimitedPublicFetch({ blocked: onlySecond, timeoutMs: 150, idleTimeoutMs: 1000 })(url)

    await expect(response.text()).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('stops reading from the host when the body passes the size limit', async () => {
    const closed = Promise.withResolvers<void>()
    const url = await serve('127.0.0.1', (_req, res) => {
      res.writeHead(200)
      const timer = setInterval(() => res.write(Buffer.alloc(1024)), 5)
      res.on('close', () => {
        clearInterval(timer)
        closed.resolve()
      })
    })

    const response = await createLimitedPublicFetch({ blocked: onlySecond, maxBytes: 4096 })(url)

    await expect(response.text()).rejects.toThrow('larger than')
    await expect(closed.promise).resolves.toBeUndefined()
  })

  it('closes the connection of a response that has no body', async () => {
    const closed = Promise.withResolvers<void>()
    const url = await serve('127.0.0.1', (_req, res) => {
      // Headers only, never ended: the host would keep the connection open.
      res.writeHead(204).flushHeaders()
      res.on('close', () => closed.resolve())
    })

    const response = await createPublicFetch({ blocked: onlySecond })(url)

    expect(response.status).toBe(204)
    expect(response.body).toBeNull()
    await expect(closed.promise).resolves.toBeUndefined()
  })

  it('rethrows the reason of a caller that cancels', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(200).write('openapi: '))
    const controller = new AbortController()
    const reason = new Error('canceled')

    const response = await createPublicFetch({ blocked: onlySecond })(url, { signal: controller.signal })
    controller.abort(reason)

    await expect(response.text()).rejects.toBe(reason)
  })
})
