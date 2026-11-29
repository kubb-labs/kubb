import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '../diagnostics.ts'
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

    await expect(createHarness({ root }, { kind: 'ci' }).read('schemas/Pet.yaml')).resolves.toBe('type: object')
  })

  it.each([
    '.env',
    'certs/server.key',
    '.git/config',
    'credentials.json',
    'k8s/secret.yaml',
    'app-secrets.yaml',
    '.docker/config.json',
    'terraform.tfvars.json',
    'token.json',
    'auth.json',
    'kubeconfig.yaml',
  ])('refuses the secret file %s inside the project', async (name) => {
    const root = await project({ [name]: 'SECRET=1' })

    await expect(codeOf(createHarness({ root }, { kind: 'cli' }).read(name))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a secret file when the set reads any folder', async () => {
    const root = await project({ 'secrets/.env.yaml': 'SECRET: 1' })

    const harness = createHarness({ root, security: { cli: { read: true } } }, { kind: 'cli' })

    await expect(codeOf(harness.read('secrets/.env.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a file that does not end in a spec extension', async () => {
    const root = await project({ 'notes.txt': 'hello' })

    await expect(codeOf(createHarness({ root }, { kind: 'cli' }).read('notes.txt'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a file outside the project', async () => {
    const root = await project({})
    const other = await project({ 'Pet.yaml': 'type: object' })

    await expect(codeOf(createHarness({ root }, { kind: 'cli' }).read(path.join(other, 'Pet.yaml')))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a link inside the project that points outside it', async () => {
    const root = await project({})
    const other = await project({ 'Pet.yaml': 'type: object' })
    await symlink(path.join(other, 'Pet.yaml'), path.join(root, 'Pet.yaml'))

    await expect(codeOf(createHarness({ root }, { kind: 'cli' }).read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a folder the config adds to read.allow', async () => {
    const root = await project({})
    const shared = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { default: { read: { allow: [shared] } } } }, { kind: 'ci' })

    await expect(harness.read(path.join(shared, 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('refuses a file the config adds to read.deny', async () => {
    const root = await project({ 'fixtures/private/Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { default: { read: { deny: ['fixtures/private/**'] } } } }, { kind: 'cli' })

    await expect(codeOf(harness.read('fixtures/private/Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a folder whose name has a lone brace', async () => {
    const root = await project({})
    const shared = await project({ 'schemas{draft/Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { default: { read: { allow: [path.join(shared, 'schemas{draft')] } } } }, { kind: 'ci' })

    await expect(harness.read(path.join(shared, 'schemas{draft', 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('reads the folder of a local input file outside the root', async () => {
    const root = await project({})
    const specs = await project({ 'openapi.yaml': 'openapi: 3.1.0', 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, input: path.join(specs, 'openapi.yaml') }, { kind: 'ci' })

    await expect(harness.read(path.join(specs, 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('reads no project file on a sandbox, whatever the default set allows', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, input: path.join(root, 'openapi.yaml'), security: { default: { read: true } } }, { kind: 'sandbox' })

    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads project files on a sandbox whose own set allows them', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { sandbox: { read: ['.'] } } }, { kind: 'sandbox' })

    await expect(harness.read('Pet.yaml')).resolves.toBe('type: object')
  })

  it('reads only the checkout on a managed agent', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })
    const checkout = await project({ 'Pet.yaml': 'type: string' })
    const harness = createHarness({ root }, { kind: 'managed', checkoutDir: checkout })

    await expect(harness.read(path.join(checkout, 'Pet.yaml'))).resolves.toBe('type: string')
    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reads a file without a spec extension when the set reads any folder', async () => {
    const root = await project({ 'schemas/Pet': 'type: object' })

    const harness = createHarness({ root, security: { agent: { read: true } } }, { kind: 'agent' })

    await expect(harness.read('schemas/Pet')).resolves.toBe('type: object')
  })

  it('reads a file whose extension the config lists in upper case', async () => {
    const root = await project({ 'notes.txt': 'type: object' })

    const harness = createHarness({ root, security: { default: { read: { extensions: ['.TXT'] } } } }, { kind: 'ci' })

    await expect(harness.read('notes.txt')).resolves.toBe('type: object')
  })

  it('keeps reading any folder when a later set only adds a deny', async () => {
    const root = await project({ 'openapi.yaml': '' })
    const outside = await project({ 'Pet.yaml': 'type: object' })
    const security = { default: { read: true }, ci: { read: { deny: ['private/**'] } } }

    const harness = createHarness({ root, security }, { kind: 'ci' })

    await expect(harness.read(path.join(outside, 'Pet.yaml'))).resolves.toBe('type: object')
  })

  it('reads no file on a restricted run whose config sets read to false', async () => {
    const root = await project({ 'Pet.yaml': 'type: object' })

    const harness = createHarness({ root, security: { mcp: { read: false } } }, { kind: 'mcp', restricted: true })

    await expect(codeOf(harness.read('Pet.yaml'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })
})

describe('Harness.fetch', () => {
  const root = os.tmpdir()

  it('returns the answer of a public host', async () => {
    const transport = memoryTransport({ 'https://example.com/openapi.yaml': () => new Response('openapi: 3.1.0') })
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

    const response = await harness.fetch('https://example.com/openapi.yaml')

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it.each(['http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://[::1]/x', 'http://169.254.169.254/latest/meta-data'])(
    'refuses the private address %s without a request',
    async (url) => {
      const transport = memoryTransport({})
      const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

      await expect(codeOf(harness.fetch(url))).resolves.toBe('KUBB_ACCESS_REFUSED')
      expect(transport.seen).toStrictEqual([])
    },
  )

  it('refuses a hostname that resolves to a private address', async () => {
    const url = await serve((_req, res) => res.end('secret'))
    const harness = createHarness({ root }, { kind: 'ci' })

    await expect(codeOf(harness.fetch(url.replace('127.0.0.1', 'localhost')))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches a private host the config adds to net.allow', async () => {
    const url = await serve((_req, res) => res.end('openapi: 3.1.0'))
    const harness = createHarness({ root, security: { default: { net: { allow: ['localhost'] } } } }, { kind: 'ci' })

    const response = await harness.fetch(url.replace('127.0.0.1', 'localhost'))

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('refuses a redirect from a public host to a private one', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.5/secret' } }),
    })
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

    await expect(codeOf(harness.fetch('https://example.com/a'))).resolves.toBe('KUBB_ACCESS_REFUSED')
    expect(transport.seen).toStrictEqual(['https://example.com/a'])
  })

  it('follows a redirect to another public host', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 301, headers: { location: 'https://cdn.example.com/b' } }),
      'https://cdn.example.com/b': () => new Response('moved'),
    })
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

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
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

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
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

    await harness.fetch('https://example.com/a')
    deadline.abort()

    expect(timeoutSpy).toHaveBeenCalledWith(60_000)
    expect(seen[0]?.aborted).toBe(true)
  })

  it('refuses a redirect from https to http', async () => {
    const transport = memoryTransport({
      'https://example.com/a': () => new Response(null, { status: 302, headers: { location: 'http://example.com/a' } }),
    })
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

    await expect(harness.fetch('https://example.com/a')).rejects.toThrow('Refused a redirect from https to http')
  })

  it('refuses a denied host that is also allowed', async () => {
    const transport = memoryTransport({})
    const security = { default: { net: { transport, allow: ['*.example.com'], deny: ['internal.example.com'] } } }
    const harness = createHarness({ root, security }, { kind: 'ci' })

    await expect(codeOf(harness.fetch('https://internal.example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a URL that holds credentials and keeps them out of the message', async () => {
    const harness = createHarness({ root, security: { default: { net: { transport: memoryTransport({}) } } } }, { kind: 'ci' })

    const error = await harness.fetch('https://user:hunter2@example.com/x?token=abc').catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: 'Refused https://example.com/x: the URL holds credentials.' })
  })

  it('refuses every request when the set has no network', async () => {
    const harness = createHarness({ root, security: { ci: { net: false } } }, { kind: 'ci' })

    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches only the listed hosts when net is a list', async () => {
    const transport = memoryTransport({ 'https://specs.corp.internal/x': () => new Response('ok') })
    const security = { default: { net: { transport } }, ci: { net: ['specs.corp.internal'] } }
    const harness = createHarness({ root, security }, { kind: 'ci' })

    await expect((await harness.fetch('https://specs.corp.internal/x')).text()).resolves.toBe('ok')
    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('reaches only the hosts a set lists after the default set turned the network off', () => {
    const security = { default: { net: false }, agent: { net: { allow: ['specs.corp.internal'] } } }

    const harness = createHarness({ root, security }, { kind: 'agent' })

    expect(harness.allows('https://specs.corp.internal/x')).toBe(true)
    expect(harness.allows('https://example.com/x')).toBe(false)
  })

  it('reaches no host on a restricted run whose config sets net to false', () => {
    const harness = createHarness({ root, security: { mcp: { net: false } } }, { kind: 'mcp', restricted: true })

    expect(harness.allows('https://example.com/x')).toBe(false)
  })

  it('reaches no public host on a restricted run whose config lists hosts', () => {
    const harness = createHarness({ root, security: { mcp: { net: ['10.0.0.5'] } } }, { kind: 'mcp', restricted: true })

    expect(harness.allows('https://example.com/x')).toBe(false)
    expect(harness.allows('http://10.0.0.5/x')).toBe(false)
  })

  it('keeps reaching a private host on a developer machine when the cli set only adds a deny', () => {
    const harness = createHarness({ root, security: { cli: { net: { deny: ['tracker.example.com'] } } } }, { kind: 'cli' })

    expect(harness.allows('http://127.0.0.1:8080/schemas/pet.yaml')).toBe(true)
    expect(harness.allows('https://tracker.example.com/x')).toBe(false)
  })

  it('trusts every path on the origin of a URL input, and no other port', () => {
    const harness = createHarness({ root, input: 'http://127.0.0.1:3000/openapi.json' }, { kind: 'agent' })

    expect(harness.allows('http://127.0.0.1:3000/schemas/pet.json')).toBe(true)
    expect(harness.allows('http://127.0.0.1:9000/admin.json')).toBe(false)
  })

  it('trusts only the URL input itself on a restricted run', () => {
    const harness = createHarness({ root, input: 'http://127.0.0.1:3000/openapi.json' }, { kind: 'agent', restricted: true })

    expect(harness.allows('http://127.0.0.1:3000/openapi.json')).toBe(true)
    expect(harness.allows('http://127.0.0.1:3000/internal/admin.json')).toBe(false)
  })

  it('reaches no host on a developer machine whose default set turns the network off', () => {
    const harness = createHarness({ root, security: { default: { net: false } } }, { kind: 'cli' })

    expect(harness.allows('https://example.com/x')).toBe(false)
  })

  it('keeps the network off when a later set only adds a deny', () => {
    const security = { default: { net: false }, agent: { net: { deny: ['example.org'] } } }

    const harness = createHarness({ root, input: 'https://example.com/openapi.json', security }, { kind: 'agent' })

    expect(harness.allows('https://example.com/openapi.json')).toBe(false)
  })

  it('says that the config cannot add a host when a restricted run refuses a listed one', async () => {
    const harness = createHarness({ root, security: { mcp: { net: ['specs.corp.internal'] } } }, { kind: 'mcp', restricted: true })

    const error = await harness.fetch('https://specs.corp.internal/x').catch((caught: unknown) => caught)

    expect(error).toMatchObject({ message: expect.stringContaining('its config cannot add one') })
  })

  it('trusts the host of a git input', () => {
    const security = { ci: { net: ['specs.corp.internal'] } }

    const harness = createHarness({ root, input: 'git+https://git.corp.internal/api.git#main:openapi.yaml', security }, { kind: 'ci' })

    expect(harness.allows('https://git.corp.internal/api.git')).toBe(true)
  })

  it('reaches a private address on a developer machine', async () => {
    const url = await serve((_req, res) => res.end('openapi: 3.1.0'))

    const response = await createHarness({ root }, { kind: 'cli' }).fetch(url)

    await expect(response.text()).resolves.toBe('openapi: 3.1.0')
  })

  it('keeps a sandbox on public hosts when the default set opens every host', async () => {
    const harness = createHarness({ root, security: { default: { net: true } } }, { kind: 'sandbox' })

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
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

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
    const harness = createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })

    await harness.fetch('https://example.com/a', { headers: { accept: 'application/json', authorization: 'Bearer token', 'x-api-key': 'key' } })

    expect(seen).toStrictEqual([
      ['example.com', 'accept', 'authorization', 'x-api-key'],
      ['example.com', 'accept', 'authorization', 'x-api-key'],
      ['cdn.example.com', 'accept'],
    ])
  })

  it('rejects for an input that is not a URL', async () => {
    const harness = createHarness({ root }, { kind: 'ci' })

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
    const harness = createHarness({ root, security: { default: { net: { transport, proxy: true } } } }, { kind: 'ci' })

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
    const harness = createHarness({ root, security: { default: { net: { transport, proxy: true } } } }, { kind: 'ci' })

    await harness.fetch('https://api.example.com/x')

    expect(seen).toStrictEqual([false])
  })

  it('refuses an unguarded transport with proxy on when no proxy is set', async () => {
    vi.stubEnv('HTTPS_PROXY', '')
    vi.stubEnv('https_proxy', '')
    const transport = memoryTransport({}, { guarded: false })
    const harness = createHarness({ root, security: { default: { net: { transport, proxy: true } } } }, { kind: 'ci' })

    await expect(codeOf(harness.fetch('https://example.com/x'))).resolves.toBe('KUBB_ACCESS_REFUSED')
    expect(transport.seen).toStrictEqual([])
  })

  it('throws for an unguarded transport on a run that must stay public', () => {
    const transport = memoryTransport({}, { guarded: false })

    expect(() => createHarness({ root, security: { default: { net: { transport } } } }, { kind: 'ci' })).toThrow('guarded')
  })

  it('accepts an unguarded transport behind a proxy', () => {
    const transport = memoryTransport({}, { guarded: false })

    expect(() => createHarness({ root, security: { default: { net: { transport, proxy: true } } } }, { kind: 'ci' })).not.toThrow()
  })
})

describe('Harness.allows', () => {
  const root = os.tmpdir()

  it('returns false for a denied host and true for another', () => {
    const harness = createHarness({ root, security: { default: { net: { deny: ['otlp.kubb.dev'] } } } }, { kind: 'cli' })

    expect(harness.allows('https://otlp.kubb.dev/v1/traces')).toBe(false)
    expect(harness.allows('https://registry.npmjs.org/@kubb/cli/latest')).toBe(true)
  })

  it('matches a port and a subdomain pattern', () => {
    const harness = createHarness({ root, security: { ci: { net: ['localhost:3000', '*.example.com'] } } }, { kind: 'ci' })

    expect(harness.allows('http://localhost:3000/openapi.json')).toBe(true)
    expect(harness.allows('http://localhost:4000/openapi.json')).toBe(false)
    expect(harness.allows('https://api.example.com/openapi.json')).toBe(true)
    expect(harness.allows('https://example.com/openapi.json')).toBe(false)
  })

  it('refuses an IPv6 address the config adds to net.deny', () => {
    const harness = createHarness({ root, security: { cli: { net: { deny: ['::1'] } } } }, { kind: 'cli' })

    expect(harness.allows('http://[::1]:8080/x')).toBe(false)
  })

  it.each(['fd00:0:0::5', '[fd00::5]:8080'])('allows the IPv6 address the config lists as %s', (pattern) => {
    const harness = createHarness({ root, security: { ci: { net: [pattern] } } }, { kind: 'ci' })

    expect(harness.allows('http://[fd00::5]:8080/x')).toBe(true)
  })
})

describe('resolveHarness', () => {
  it('returns the same harness for the same config', () => {
    const config = { root: os.tmpdir(), input: './openapi.yaml', security: { default: { net: false } } }

    expect(resolveHarness({ config })).toBe(resolveHarness({ config: { ...config } }))
  })
})
