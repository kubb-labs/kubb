import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Diagnostics } from '@kubb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHarness } from './harness.ts'

const folders: Array<string> = []
const servers: Array<http.Server> = []

async function project(files: Record<string, string> = {}): Promise<string> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'kubb-harness-')))
  folders.push(root)
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), content)
  }
  return root
}

async function serve(handler: http.RequestListener): Promise<URL> {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return new URL(`http://localhost:${(server.address() as AddressInfo).port}/openapi.yaml`)
}

type Answer = { status?: number; location?: string; body?: string }

/**
 * Plays the public internet: each request goes to a local server that answers by the URL it was sent to, so a test
 * needs no real host. `seen` lists those URLs.
 */
async function internet(answer: (url: URL) => Answer) {
  const seen: Array<string> = []
  const origin = await serve((req, res) => {
    const { status = 200, location, body = '' } = answer(new URL(req.headers['x-url'] as string))
    res.writeHead(status, location ? { location } : {}).end(body)
  })
  const request = http.request
  const forward = ((url: URL, _options: http.RequestOptions, callback: (res: http.IncomingMessage) => void) => {
    seen.push(url.href)
    return request(origin, { agent: false, headers: { 'x-url': url.href } }, callback)
  }) as unknown as typeof http.request
  const spies = [vi.spyOn(http, 'request').mockImplementation(forward), vi.spyOn(https, 'request').mockImplementation(forward)]

  return { seen, [Symbol.dispose]: () => spies.forEach((spy) => spy.mockRestore()) }
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  )
  return error instanceof Diagnostics.Error ? error.diagnostic.code : undefined
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })))
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }),
  )
})

describe('createHarness().read', () => {
  it('reads a spec file inside a folder, named from the root', async () => {
    const root = await project({ 'schemas/Pet.yaml': 'type: object' })

    await expect(createHarness({ root, folders: [root] }).read('schemas/Pet.yaml')).resolves.toBe('type: object')
  })

  it('reads no file without a folder, not even inside the root', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    await expect(codeOf(createHarness({ root }).read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a file outside its folders', async () => {
    const root = await project()
    const other = await project({ 'Pet.yaml': 'type: object' })

    await expect(codeOf(createHarness({ root, folders: [root] }).read(path.join(other, 'Pet.yaml')))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a link inside a folder that points outside it', async () => {
    const root = await project()
    const other = await project({ 'Pet.yaml': 'type: object' })
    await symlink(path.join(other, 'Pet.yaml'), path.join(root, 'Pet.yaml'))

    await expect(codeOf(createHarness({ root, folders: [root] }).read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a link with a harmless name that points at a secret file in the same folder', async () => {
    const root = await project({ 'secrets.yaml': 'token: 1' })
    await symlink(path.join(root, 'secrets.yaml'), path.join(root, 'Pet.yaml'))

    await expect(createHarness({ root, folders: [root] }).read('Pet.yaml')).rejects.toThrow('it is a secret file')
  })

  it('reads through a folder that is itself a link', async () => {
    const real = await project({ 'Pet.yaml': 'type: object' })
    const parent = await project()
    const root = path.join(parent, 'project')
    await symlink(real, root)

    await expect(createHarness({ root, folders: [root] }).read('Pet.yaml')).resolves.toBe('type: object')
  })

  it('refuses a file that does not end in a spec extension', async () => {
    const root = await project({ 'notes.txt': 'hello' })

    await expect(createHarness({ root, folders: [root] }).read('notes.txt')).rejects.toThrow('must end in .json, .yaml, .yml, .md')
  })

  it('reads a folder withFolder() adds, and leaves the first harness as it was', async () => {
    const root = await project()
    const checkout = await project({ 'Pet.yaml': 'type: string' })
    const file = path.join(checkout, 'Pet.yaml')
    const harness = createHarness({ root })

    await expect(harness.withFolder(checkout).read(file)).resolves.toBe('type: string')
    await expect(codeOf(harness.read(file))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })
})

describe('createHarness().fetch', () => {
  const root = os.tmpdir()

  it('returns the answer of a public host', async () => {
    using _ = await internet(() => ({ body: 'openapi: 3.1.0' }))

    const response = await createHarness({ root }).fetch('https://example.com/openapi.yaml')

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it.each(['http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://[::1]/x', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd'])(
    'refuses %s without a request',
    async (url) => {
      using web = await internet(() => ({}))

      await expect(codeOf(createHarness({ root }).fetch(url))).resolves.toBe('KUBB_ACCESS_REFUSED')
      expect(web.seen).toStrictEqual([])
    },
  )

  it('refuses a hostname that resolves to a private address', async () => {
    const url = await serve((_req, res) => res.end('secret'))

    await expect(codeOf(createHarness({ root }).fetch(url))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches a private host that `hosts` lists', async () => {
    const url = await serve((_req, res) => res.end('openapi: 3.1.0'))

    const response = await createHarness({ root, hosts: [url.host] }).fetch(url)

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('refuses a redirect from a public host to a private one', async () => {
    using web = await internet(() => ({ status: 302, location: 'https://10.0.0.5/secret' }))

    await expect(codeOf(createHarness({ root }).fetch('https://example.com/a'))).resolves.toBe('KUBB_ACCESS_REFUSED')
    expect(web.seen).toStrictEqual(['https://example.com/a'])
  })

  it('refuses a redirect from a public host to a hostname that resolves to a private address', async () => {
    const secret = await serve((_req, res) => res.end('secret'))
    const request = http.request
    using _ = await internet(() => ({ status: 302, location: secret.href }))
    const answer = vi.mocked(http.request).getMockImplementation() as typeof http.request
    // The second hop connects for real, so the harness's own DNS check decides.
    vi.mocked(http.request).mockImplementation(((url: URL, ...rest: [http.RequestOptions]) =>
      url.host === secret.host ? request(url, ...rest) : answer(url, ...rest)) as typeof http.request)

    await expect(codeOf(createHarness({ root }).fetch('http://example.com/a'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('follows a redirect to another public host', async () => {
    using _ = await internet((url) => (url.pathname === '/a' ? { status: 301, location: 'https://cdn.example.com/b' } : { body: `moved to ${url.host}` }))

    const response = await createHarness({ root }).fetch('https://example.com/a')

    await expect(response.text()).resolves.toBe('moved to cdn.example.com')
  })

  it('stops following redirects after 5 hops', async () => {
    using web = await internet((url) => ({ status: 302, location: `${url.pathname}x` }))

    await expect(createHarness({ root }).fetch('https://example.com/a')).rejects.toThrow('Stopped after 5 redirects')
    expect(web.seen).toHaveLength(6)
  })

  it('refuses a redirect from https to http', async () => {
    using _ = await internet(() => ({ status: 302, location: 'http://example.com/a' }))

    await expect(createHarness({ root }).fetch('https://example.com/a')).rejects.toThrow('Refused a redirect from https to http')
  })

  it('refuses a URL that holds credentials and keeps them out of the message', async () => {
    const error = await createHarness({ root })
      .fetch('https://user:hunter2@example.com/x?token=abc')
      .catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: 'Refused https://example.com/x: the URL holds credentials.' })
  })

  it('stops a request after 60 seconds', async () => {
    const url = await serve(() => {})
    const deadline = new AbortController()
    using timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)

    const response = createHarness({ root, hosts: [url.host] }).fetch(url)
    deadline.abort(new Error('timed out'))

    await expect(response).rejects.toThrow('timed out')
    expect(timeoutSpy).toHaveBeenCalledWith(60_000)
  })

  it('stops a request the caller cancels', async () => {
    const url = await serve(() => {})
    const controller = new AbortController()

    const response = createHarness({ root, hosts: [url.host] }).fetch(url, { signal: controller.signal })
    controller.abort(new Error('canceled'))

    await expect(response).rejects.toThrow('canceled')
  })

  it('rejects for an input that is not a URL', async () => {
    await expect(createHarness({ root }).fetch('not a url')).rejects.toThrow('Invalid URL')
  })
})

describe('createHarness().allows', () => {
  const root = os.tmpdir()

  it.each([
    ['https://example.com/openapi.json', true],
    ['http://10.0.0.5/openapi.json', false],
    ['http://10.0.0.5:9000/openapi.json', true],
    ['http://[fd00::5]:8080/x', true],
    ['http://[fd00::6]:8080/x', false],
    ['https://token@example.com/api.git', true],
    ['https://token@10.0.0.5/api.git', false],
    ['not a url', false],
  ])('answers for %s: %s', (url, expected) => {
    const harness = createHarness({ root, hosts: ['10.0.0.5:9000', 'fd00::5:8080'] })

    expect(harness.allows(url)).toBe(expected)
  })

  it('passes a private hostname, which only fetch() refuses once it resolves', () => {
    expect(createHarness({ root }).allows('http://localhost:4000/openapi.json')).toBe(true)
  })
})
