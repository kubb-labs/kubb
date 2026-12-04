import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '../diagnostics.ts'
import type { Diagnostic } from '../diagnostics.ts'
import { createHarness, resolveHarness } from './Harness.ts'
import type { Transport } from './types.ts'

const folders: Array<string> = []
const servers: Array<http.Server> = []

async function project(files: Record<string, string>): Promise<string> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'kubb-harness-')))
  folders.push(root)
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), content)
  }
  return root
}

async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

// Answers from memory and records each URL it was asked for.
function memoryTransport(answers: Record<string, () => Response>, { guarded = true }: { guarded?: boolean } = {}): Transport & { seen: Array<string> } {
  const seen: Array<string> = []
  return {
    guarded,
    seen,
    async fetch(url) {
      seen.push(url.href)
      return answers[url.href]?.() ?? new Response('not found', { status: 404 })
    },
  }
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  )
  return error instanceof Diagnostics.Error ? error.diagnostic.code : undefined
}

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })))
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }),
  )
})

describe('Harness.read', () => {
  it('reads a spec file inside the project', async () => {
    const root = await project({ 'schemas/Pet.yaml': 'type: object' })

    await expect(createHarness({ root }).read('schemas/Pet.yaml')).resolves.toBe('type: object')
  })

  it.each([
    '.env',
    'certs/server.key',
    '.git/config',
    'credentials.json',
    'k8s/secret.yaml',
    '.docker/config.json',
    'terraform.tfvars.json',
    'token.json',
    'auth.json',
    'kubeconfig.yaml',
  ])('refuses the secret file %s inside the project', async (name) => {
    const root = await project({ [name]: 'SECRET=1' })

    await expect(codeOf(createHarness({ root }).read(name))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a secret file when the config reads any folder', async () => {
    const root = await project({ 'secrets/.env.yaml': 'SECRET: 1' })

    const harness = createHarness({ root, security: { read: true } })

    await expect(codeOf(harness.read('secrets/.env.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a file that does not end in a spec extension', async () => {
    const root = await project({ 'notes.txt': 'hello' })

    await expect(codeOf(createHarness({ root }).read('notes.txt'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a file outside the project', async () => {
    const root = await project({})
    const other = await project({ 'Pet.yaml': 'type: object' })

    await expect(codeOf(createHarness({ root }).read(path.join(other, 'Pet.yaml')))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a link inside the project that points outside it', async () => {
    const root = await project({})
    const other = await project({ 'Pet.yaml': 'type: object' })
    await symlink(path.join(other, 'Pet.yaml'), path.join(root, 'Pet.yaml'))

    await expect(codeOf(createHarness({ root }).read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a folder the config adds to read.allow', async () => {
    const root = await project({})
    const shared = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { read: { allow: [shared] } } })

    await expect(harness.read(path.join(shared, 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('refuses a file the config adds to read.deny', async () => {
    const root = await project({ 'fixtures/private/Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { read: { deny: ['fixtures/private/**'] } } })

    await expect(codeOf(harness.read('fixtures/private/Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a folder whose name has a lone brace', async () => {
    const root = await project({})
    const shared = await project({ 'schemas{draft/Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { read: { allow: [path.join(shared, 'schemas{draft')] } } })

    await expect(harness.read(path.join(shared, 'schemas{draft', 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('reads the folder of a local input file outside the root', async () => {
    const root = await project({})
    const specs = await project({ 'openapi.yaml': 'openapi: 3.1.0', 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, input: path.join(specs, 'openapi.yaml') })

    await expect(harness.read(path.join(specs, 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('reads no file when `read` is false, not even beside the input', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, input: path.join(root, 'openapi.yaml'), security: { read: false }, locked: true })

    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads only the checkout on a managed agent', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })
    const checkout = await project({ 'Pet.yaml': 'type: string' })
    const harness = createHarness({ root, security: { read: false }, locked: true }).withFolder(checkout)

    await expect(harness.read(path.join(checkout, 'Pet.yaml'))).resolves.toBe('type: string')
    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a file without a spec extension when the config reads any folder', async () => {
    const root = await project({ 'schemas/Pet': 'type: object' })

    const harness = createHarness({ root, security: { read: true } })

    await expect(harness.read('schemas/Pet')).resolves.toBe('type: object')
  })

  it('reads a file whose extension the config lists in upper case', async () => {
    const root = await project({ 'notes.txt': 'type: object' })

    const harness = createHarness({ root, security: { read: { extensions: ['.TXT'] } } })

    await expect(harness.read('notes.txt')).resolves.toBe('type: object')
  })

  it('reads no file on a locked run whose config sets read to false', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { read: false }, locked: true })

    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })
})

describe('Harness.fetch', () => {
  const root = os.tmpdir()

  it('returns the answer of a public host', async () => {
    const transport = memoryTransport({ 'https://example.com/openapi.yaml': () => new Response('openapi: 3.1.0') })
    const harness = createHarness({ root, security: { net: { transport } } })

    const response = await harness.fetch('https://example.com/openapi.yaml')

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it.each(['http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://[::1]/x', 'http://169.254.169.254/latest/meta-data'])(
    'refuses the private address %s without a request',
    async (url) => {
      const transport = memoryTransport({})
      const harness = createHarness({ root, security: { net: { transport } } })

      await expect(codeOf(harness.fetch(url))).resolves.toBe('KUBB_ACCESS_REFUSED')
      expect(transport.seen).toStrictEqual([])
    },
  )

  it('refuses a hostname that resolves to a private address', async () => {
    const url = await serve((_req, res) => res.end('secret'))
    const harness = createHarness({ root })

    await expect(codeOf(harness.fetch(url.replace('127.0.0.1', 'localhost')))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches a private host the config adds to net.allow', async () => {
    const url = await serve((_req, res) => res.end('openapi: 3.1.0'))
    const harness = createHarness({ root, security: { net: { allow: ['localhost'] } } })

    const response = await harness.fetch(url.replace('127.0.0.1', 'localhost'))

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('refuses a redirect from a public host to a private one', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.5/secret' } }),
    })
    const harness = createHarness({ root, security: { net: { transport } } })

    await expect(codeOf(harness.fetch('https://example.com/a'))).resolves.toBe('KUBB_ACCESS_REFUSED')
    expect(transport.seen).toStrictEqual(['https://example.com/a'])
  })

  it('follows a redirect to another public host', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 301, headers: { location: 'https://cdn.example.com/b' } }),
      'https://cdn.example.com/b': () => new Response('moved'),
    })
    const harness = createHarness({ root, security: { net: { transport } } })

    const response = await harness.fetch('https://example.com/a')

    await expect(response.text()).resolves.toBe('moved')
  })

  it('stops following redirects after 5 hops', async () => {
    const transport: Transport = {
      guarded: true,
      async fetch(url) {
        return new Response(null, { status: 302, headers: { location: `${url.pathname}x` } })
      },
    }
    const harness = createHarness({ root, security: { net: { transport } } })

    await expect(harness.fetch('https://example.com/a')).rejects.toThrow('Stopped after 5 redirects')
  })

  it('hands the transport a signal that fires after 60 seconds', async () => {
    const deadline = new AbortController()
    using timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const seen: Array<AbortSignal> = []
    const transport: Transport = {
      guarded: true,
      async fetch(_url, { signal }) {
        seen.push(signal)
        return new Response('ok')
      },
    }
    const harness = createHarness({ root, security: { net: { transport } } })

    await harness.fetch('https://example.com/a')
    deadline.abort()

    expect(timeoutSpy).toHaveBeenCalledWith(60_000)
    expect(seen[0]?.aborted).toBe(true)
  })

  it('refuses a redirect from https to http', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 302, headers: { location: 'http://example.com/a' } }),
    })
    const harness = createHarness({ root, security: { net: { transport } } })

    await expect(harness.fetch('https://example.com/a')).rejects.toThrow('Refused a redirect from https to http')
  })

  it('refuses a denied host that is also allowed', async () => {
    const transport = memoryTransport({})
    const security = { net: { transport, allow: ['*.example.com'], deny: ['internal.example.com'] } }
    const harness = createHarness({ root, security })

    await expect(codeOf(harness.fetch('https://internal.example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a URL that holds credentials and keeps them out of the message', async () => {
    const harness = createHarness({ root, security: { net: { transport: memoryTransport({}) } } })

    const error = await harness.fetch('https://user:hunter2@example.com/x?token=abc').catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: 'Refused https://example.com/x: the URL holds credentials.' })
  })

  it('refuses every request when the config turns the network off', async () => {
    const harness = createHarness({ root, security: { net: false } })

    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches only the listed hosts when public hosts are off', async () => {
    const transport = memoryTransport({ 'https://specs.corp.internal/x': () => new Response('ok') })
    const security = { net: { transport, public: false, allow: ['specs.corp.internal'] } }
    const harness = createHarness({ root, security })

    await expect((await harness.fetch('https://specs.corp.internal/x')).text()).resolves.toBe('ok')
    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches no host on a locked run whose config sets net to false', () => {
    const harness = createHarness({ root, security: { net: false }, locked: true })

    expect(harness.allows('https://example.com/x')).toBe(false)
  })

  it('reaches no public host on a locked run whose config lists hosts', () => {
    const harness = createHarness({ root, security: { net: { public: false, allow: ['10.0.0.5'] } }, locked: true })

    expect(harness.allows('https://example.com/x')).toBe(false)
    expect(harness.allows('http://10.0.0.5/x')).toBe(false)
  })

  it('reaches any host when the config sets net to true, but not a denied one', () => {
    const open = createHarness({ root, security: { net: true } })
    const denied = createHarness({ root, security: { net: { deny: ['tracker.example.com'] } } })

    expect(open.allows('http://127.0.0.1:8080/schemas/pet.yaml')).toBe(true)
    expect(denied.allows('https://tracker.example.com/x')).toBe(false)
  })

  it('trusts every path on the origin of a URL input, and no other port', () => {
    const harness = createHarness({ root, input: 'http://127.0.0.1:3000/openapi.json' })

    expect(harness.allows('http://127.0.0.1:3000/schemas/pet.json')).toBe(true)
    expect(harness.allows('http://127.0.0.1:9000/admin.json')).toBe(false)
  })

  it('says that the config cannot add a host when a locked run refuses a listed one', async () => {
    const harness = createHarness({ root, security: { net: { public: false, allow: ['specs.corp.internal'] } }, locked: true })

    const error = await harness.fetch('https://specs.corp.internal/x').catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: expect.stringContaining('its config cannot add one') })
  })

  it('trusts the host of a git input', () => {
    const security = { net: { public: false, allow: ['specs.corp.internal'] } }

    const harness = createHarness({ root, input: 'git+https://git.corp.internal/api.git#main:openapi.yaml', security })

    expect(harness.allows('https://git.corp.internal/api.git')).toBe(true)
  })

  it('reaches a private address the config allows', async () => {
    const url = await serve((_req, res) => res.end('openapi: 3.1.0'))

    const response = await createHarness({ root, security: { net: { allow: ['127.0.0.1'] } } }).fetch(url)

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('keeps a shared run on public hosts when the config opens every host', async () => {
    const harness = createHarness({ root, security: { read: false, net: true }, locked: true })

    await expect(codeOf(harness.fetch('http://127.0.0.1/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('sends the request headers to the transport', async () => {
    const seen: Array<string | null> = []
    const transport: Transport = {
      guarded: true,
      async fetch(_url, { headers }) {
        seen.push(headers.get('accept'))
        return new Response('{}')
      },
    }
    const harness = createHarness({ root, security: { net: { transport } } })

    await harness.fetch('https://example.com/index.json', { headers: { accept: 'application/json' } })

    expect(seen).toStrictEqual(['application/json'])
  })

  it('drops credential headers on a redirect to another origin and keeps them on the same origin', async () => {
    const seen: Array<Array<string>> = []
    const transport: Transport = {
      guarded: true,
      async fetch(url, { headers }) {
        seen.push([url.host, ...[...headers.keys()].sort()])
        if (url.pathname === '/a') return new Response(null, { status: 302, headers: { location: '/b' } })
        if (url.pathname === '/b') return new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/c' } })
        return new Response('ok')
      },
    }
    const harness = createHarness({ root, security: { net: { transport } } })

    await harness.fetch('https://example.com/a', { headers: { accept: 'application/json', authorization: 'Bearer token', 'x-api-key': 'key' } })

    expect(seen).toStrictEqual([
      ['example.com', 'accept', 'authorization', 'x-api-key'],
      ['example.com', 'accept', 'authorization', 'x-api-key'],
      ['cdn.example.com', 'accept'],
    ])
  })

  it('rejects for an input that is not a URL', async () => {
    const harness = createHarness({ root })

    await expect(harness.fetch('not a url')).rejects.toThrow('Invalid URL')
  })

  it.each([
    ['', false],
    ['http://proxy.internal:3128', true],
  ])('with proxy on and HTTPS_PROXY set to "%s", tells the transport proxy %s', async (value, expected) => {
    vi.stubEnv('HTTPS_PROXY', value)
    vi.stubEnv('https_proxy', value)
    const seen: Array<boolean> = []
    const transport: Transport = {
      guarded: true,
      async fetch(_url, { proxy }) {
        seen.push(proxy)
        return new Response('ok')
      },
    }
    const harness = createHarness({ root, security: { net: { transport, proxy: true } } })

    await harness.fetch('https://example.com/x')

    expect(seen).toStrictEqual([expected])
  })

  it.each(['example.com', '.example.com', '*'])('connects directly to a host that NO_PROXY lists as "%s"', async (entry) => {
    vi.stubEnv('HTTPS_PROXY', 'http://proxy.internal:3128')
    vi.stubEnv('NO_PROXY', `localhost, ${entry}`)
    const seen: Array<boolean> = []
    const transport: Transport = {
      guarded: true,
      async fetch(_url, { proxy }) {
        seen.push(proxy)
        return new Response('ok')
      },
    }
    const harness = createHarness({ root, security: { net: { transport, proxy: true } } })

    await harness.fetch('https://api.example.com/x')

    expect(seen).toStrictEqual([false])
  })

  it('refuses an unguarded transport with proxy on when no proxy is set', async () => {
    vi.stubEnv('HTTPS_PROXY', '')
    vi.stubEnv('https_proxy', '')
    const transport = memoryTransport({}, { guarded: false })
    const harness = createHarness({ root, security: { net: { transport, proxy: true } } })

    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
    expect(transport.seen).toStrictEqual([])
  })

  it('throws for an unguarded transport on a run that must stay public', () => {
    const transport = memoryTransport({}, { guarded: false })

    expect(() => createHarness({ root, security: { net: { transport } } })).toThrow('guarded')
  })

  it('accepts an unguarded transport behind a proxy', () => {
    const transport = memoryTransport({}, { guarded: false })

    expect(() => createHarness({ root, security: { net: { transport, proxy: true } } })).not.toThrow()
  })
})

describe('Harness.allows', () => {
  const root = os.tmpdir()

  it('returns false for a denied host and true for another', () => {
    const harness = createHarness({ root, security: { net: { deny: ['otlp.kubb.dev'] } } })

    expect(harness.allows('https://otlp.kubb.dev/v1/traces')).toBe(false)
    expect(harness.allows('https://registry.npmjs.org/@kubb/cli/latest')).toBe(true)
  })

  it('matches a port and a subdomain pattern', () => {
    const harness = createHarness({ root, security: { net: { public: false, allow: ['localhost:3000', '*.example.com'] } } })

    expect(harness.allows('http://localhost:3000/openapi.json')).toBe(true)
    expect(harness.allows('http://localhost:4000/openapi.json')).toBe(false)
    expect(harness.allows('https://api.example.com/openapi.json')).toBe(true)
    expect(harness.allows('https://example.com/openapi.json')).toBe(false)
  })

  it('refuses an IPv6 address the config adds to net.deny', () => {
    const harness = createHarness({ root, security: { net: { allow: ['::1'], deny: ['::1'] } } })

    expect(harness.allows('http://[::1]:8080/x')).toBe(false)
  })

  it.each(['fd00:0:0::5', '[fd00::5]:8080'])('allows the IPv6 address the config lists as %s', (pattern) => {
    const harness = createHarness({ root, security: { net: { public: false, allow: [pattern] } } })

    expect(harness.allows('http://[fd00::5]:8080/x')).toBe(true)
  })
})

describe('resolveHarness', () => {
  it('returns the same harness for the same config', () => {
    const config = { root: os.tmpdir(), input: './openapi.yaml', security: { net: false } }

    expect(resolveHarness({ config })).toBe(resolveHarness({ config: { ...config } }))
  })

  it('returns one warn-only harness per root for a config without security', () => {
    const harness = resolveHarness({ config: { root: os.tmpdir() } })

    expect(harness.warnOnly).toBe(true)
    expect(resolveHarness({ config: { root: os.tmpdir(), input: './other.yaml' } })).toBe(harness)
    expect(createHarness({ root: os.tmpdir() }).warnOnly).toBe(false)
  })

  it('reads a secret file without security, and reports a warning instead of refusing', async () => {
    const root = await project({ '.env': 'TOKEN=1', 'pet.yaml': 'type: string' })
    const harness = resolveHarness({ config: { root } })
    const reported: Array<Diagnostic> = []

    const contents = await Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      async () => [await harness.read('.env'), await harness.read('pet.yaml')],
    )

    expect(contents).toStrictEqual(['TOKEN=1', 'type: string'])
    expect(reported).toMatchObject([
      { code: Diagnostics.code.accessRefused, severity: 'warning', message: expect.stringContaining('matches the deny pattern `.env`') },
    ])
  })

  it('allows every host without security, and fetches with the global fetch', async () => {
    const harness = resolveHarness({ config: { root: os.tmpdir() } })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'))

    expect(harness.allows('http://127.0.0.1:8080/spec.yaml')).toBe(true)
    await expect((await harness.fetch('http://127.0.0.1:8080/spec.yaml')).text()).resolves.toBe('ok')
    expect(fetchSpy).toHaveBeenCalledOnce()
    fetchSpy.mockRestore()
  })
})
