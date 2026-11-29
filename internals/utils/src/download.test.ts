import http from 'node:http'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { download, isNotPublicAddressError } from './download.ts'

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

function stubEnv(values: Record<string, string>): Disposable {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value)
  return { [Symbol.dispose]: () => vi.unstubAllEnvs() }
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }),
  )
})

// One GET with a signal that never fires unless the test passes its own.
function get(url: string, { blocked, signal = new AbortController().signal }: { blocked?: net.BlockList; signal?: AbortSignal } = {}): Promise<Response> {
  return download({ url: new URL(url), signal, blocked })
}

describe('download with the public-only lookup', () => {
  it('returns the body of an allowed host', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.end('openapi: 3.1.0'))

    const response = await get(url, { blocked: onlySecond })

    expect(response.status).toBe(200)
    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('recognizes a refusal from another copy of this module by its name', () => {
    const fromOtherCopy = Object.assign(new Error('10.0.0.1 is not a public address'), { name: 'NotPublicAddressError' })

    expect(isNotPublicAddressError({ message: 'wrapped', cause: fromOtherCopy })).toBe(true)
    expect(isNotPublicAddressError(new Error('wrapped', { cause: new Error('other') }))).toBe(false)
  })

  it('refuses an IP literal and a name that resolves to a private address', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.end('secret'))

    await expect(get(url)).rejects.toThrow('not a public address')
    await expect(get(url.replace('127.0.0.1', 'localhost'))).rejects.toThrow('not a public address')
  })

  it('refuses a scheme other than http and https', async () => {
    await expect(get('file:///etc/passwd')).rejects.toThrow('http and https')
  })

  // Node runs socket timeouts on its own timers, which fake timers do not reach, so this test takes the callback and fires it by hand.
  it('fails a body that stalls for 30 seconds after the headers', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(200).write('openapi: '))
    const idle: Array<[number, () => void]> = []
    using _timeoutSpy = vi.spyOn(http.ClientRequest.prototype, 'setTimeout').mockImplementation(function (this: http.ClientRequest, ms, callback) {
      idle.push([ms, callback!])
      return this
    })

    const response = await get(url, { blocked: onlySecond })
    const [[ms, fire] = [0, () => {}]] = idle
    fire()

    expect(ms).toBe(30_000)
    await expect(response.text()).rejects.toThrow('sent nothing for 30 seconds')
  })

  it('stops reading from the host when the body passes 50 MB', async () => {
    const closed = Promise.withResolvers<void>()
    const chunk = Buffer.alloc(1024 * 1024)
    const url = await serve('127.0.0.1', (_req, res) => {
      res.writeHead(200)
      // 60 MB, more than the limit, written as fast as the connection takes it.
      let sent = 0
      const send = () => {
        while (sent < 60 && !res.destroyed) {
          sent++
          if (!res.write(chunk)) return res.once('drain', send)
        }
      }
      send()
      res.on('close', () => closed.resolve())
    })

    const response = await get(url, { blocked: onlySecond })

    await expect(response.text()).rejects.toThrow('larger than 50 MB')
    await expect(closed.promise).resolves.toBeUndefined()
  })

  it('closes the connection of a response that has no body', async () => {
    const closed = Promise.withResolvers<void>()
    const url = await serve('127.0.0.1', (_req, res) => {
      // Headers only, never ended: the host would keep the connection open.
      res.writeHead(204).flushHeaders()
      res.on('close', () => closed.resolve())
    })

    const response = await get(url, { blocked: onlySecond })

    expect(response.status).toBe(204)
    expect(response.body).toBeNull()
    await expect(closed.promise).resolves.toBeUndefined()
  })

  it('rejects a status outside 200 to 599 instead of throwing outside the promise', async () => {
    const url = await serve('127.0.0.1', (req) => req.socket.end('HTTP/1.1 600 Odd\r\ncontent-length: 0\r\n\r\n'))

    await expect(get(url, { blocked: onlySecond })).rejects.toThrow('HTTP 600')
  })

  it('rejects a switch to another protocol', async () => {
    const url = await serve('127.0.0.1', (req) => req.socket.write('HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: websocket\r\n\r\n'))

    await expect(get(url, { blocked: onlySecond })).rejects.toThrow('switched protocols')
  })

  it('rejects a connection that closes before it answers', async () => {
    const url = await serve('127.0.0.1', (req) => req.socket.destroy())

    await expect(get(url, { blocked: onlySecond })).rejects.toThrow()
  })

  it('checks the address itself when proxy variables are set', async () => {
    const proxied = vi.fn()
    const proxy = await serve('127.0.0.1', (_req, res) => {
      proxied()
      res.end('openapi: 3.1.0')
    })
    using _proxyEnv = stubEnv({ HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NODE_USE_ENV_PROXY: '1' })
    using requestSpy = vi.spyOn(http, 'request')

    await expect(get(`${proxy.replace('127.0.0.1', 'localhost')}/openapi.yaml`)).rejects.toThrow('not a public address')
    expect(requestSpy.mock.calls[0]?.[1]).toMatchObject({ agent: false, lookup: expect.any(Function) })
    expect(proxied).not.toHaveBeenCalled()
  })

  it('rethrows the reason of a caller that cancels', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(200).write('openapi: '))
    const controller = new AbortController()
    const reason = new Error('canceled')

    const response = await get(url, { blocked: onlySecond, signal: controller.signal })
    controller.abort(reason)

    await expect(response.text()).rejects.toBe(reason)
  })
})

describe('download', () => {
  const lookup: net.LookupFunction = (_hostname, options, callback) =>
    options.all ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4)

  it('connects to a private address through the lookup it is given', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.end('openapi: 3.1.0'))

    const response = await download({ url: new URL(url.replace('127.0.0.1', 'spec.test')), signal: AbortSignal.timeout(5000), lookup })

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('returns a redirect without following it', async () => {
    const url = await serve('127.0.0.1', (_req, res) => res.writeHead(302, { location: 'http://example.com/' }).end())

    const response = await download({ url: new URL(url), signal: AbortSignal.timeout(5000), lookup })

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://example.com/')
  })

  it('sends the request headers', async () => {
    const url = await serve('127.0.0.1', (req, res) => res.end(req.headers.accept))

    const response = await download({ url: new URL(url), signal: AbortSignal.timeout(5000), lookup, headers: new Headers({ accept: 'application/json' }) })

    await expect(response.text()).resolves.toBe('application/json')
  })

  it('sends the request through HTTP_PROXY when proxy is set', async () => {
    const proxy = await serve('127.0.0.1', (req, res) => res.end(`proxied ${req.url}`))
    using _ = stubEnv({ HTTP_PROXY: proxy, http_proxy: proxy, NO_PROXY: '', no_proxy: '' })

    const response = await download({ url: new URL('http://spec.test/openapi.yaml'), signal: AbortSignal.timeout(5000), lookup, proxy: true })

    await expect(response.text()).resolves.toBe('proxied http://spec.test/openapi.yaml')
  })

  it('asks the proxy to open a tunnel for an https URL, and never resolves the target itself', async () => {
    const tunnels: Array<string> = []
    const resolved: Array<string> = []
    const proxy = await serve('127.0.0.1', (_req, res) => res.end())
    servers.at(-1)?.on('connect', (req, socket) => {
      tunnels.push(req.url ?? '')
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
    })
    using _ = stubEnv({ HTTPS_PROXY: proxy, https_proxy: proxy, NO_PROXY: '', no_proxy: '' })
    const recording: net.LookupFunction = (hostname, options, callback) => {
      resolved.push(hostname)
      return lookup(hostname, options, callback)
    }

    const request = download({ url: new URL('https://spec.test/openapi.yaml'), signal: AbortSignal.timeout(5000), lookup: recording, proxy: true })

    await expect(request).rejects.toThrow()
    expect({ tunnels, resolved }).toStrictEqual({ tunnels: ['spec.test:443'], resolved: [] })
  })

  it('rejects a proxied request on a Node release whose agent ignores the proxy', async () => {
    const { node } = process.versions
    Object.defineProperty(process.versions, 'node', { value: '24.3.0', configurable: true })
    using _ = { [Symbol.dispose]: () => void Object.defineProperty(process.versions, 'node', { value: node, configurable: true }) }

    const request = download({ url: new URL('http://spec.test/openapi.yaml'), signal: AbortSignal.timeout(5000), lookup, proxy: true })

    await expect(request).rejects.toThrow('cannot send a request through a proxy')
  })
})
