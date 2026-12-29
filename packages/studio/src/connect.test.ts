import { createHash } from 'node:crypto'
import { writeFile as writeFileCallback, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Duplex, PassThrough } from 'node:stream'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { ast } from '@kubb/ast'
import { type Adapter, type AdapterParseOptions, checkoutGitInput, type Config, defineExtension, Diagnostics, Hookable, type KubbHooks } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { read } from '@internals/utils'
import { RpcSession, type RpcStub } from 'capnweb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ConnectRunnerOptions, connectRunner, IncompatibleRunnerError, InvalidRunnerTokenError, runConnection, serveRunner } from './connect.ts'
import { lineTransport } from './lineTransport.ts'
import type { OpenRpc } from './session.ts'
import {
  RUNNER_INSTANCE_HEADER,
  type RunnerApi,
  RunnerCloseCode,
  RunnerMessage,
  RunnerPermission,
  type RunnerConnectInfo,
  RunnerSignatureContext,
  type ConfigEdit,
  ConfigEditOperation,
  type ConfigRef,
  type GenerateInput,
  MAX_DOCUMENT_BYTES,
  MAX_FILES_PER_REQUEST,
  MAX_PAGE_LINES,
} from './protocol.ts'
import type { GenerationRun } from './protocol.ts'
import { generateRunnerKey, getRunnerPublicKey, verifyRunnerSignature } from './runnerKey.ts'
import type { CacheStorage } from './cacheStorage.ts'
import { projectConfig, root } from './testing.ts'

vi.mock('../package.json', () => ({ version: '5.0.0-test' }))

// Reconnects wait for nothing, so a test sees the next socket straight away.
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(async () => {}) }))

// `kubb add` is the CLI's own command; the test checks what the runner runs it with.
const x = vi.hoisted(() => vi.fn())
vi.mock('tinyexec', () => ({ x }))

// Studio may add a plugin of its own, which the runner imports by package name.
vi.mock('@kubb/plugin-ts', () => ({ pluginTs: (options: unknown) => ({ meta: { name: 'plugin-ts' }, options }) }))

// Recorded but real, so a test can make one removal fail.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, rm: vi.fn(actual.rm) }
})

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return { ...actual, writeFile: vi.fn(actual.writeFile) }
})

vi.mock('@kubb/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@kubb/core')>()
  return { ...core, checkoutGitInput: vi.fn(core.checkoutGitInput) }
})

// The kept generations live in memory, so a test never writes to `node_modules/.cache`.
const kept = vi.hoisted(() => ({ cache: undefined as CacheStorage | undefined }))
vi.mock('./cacheStorage.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./cacheStorage.ts')>()
  const testing = await import('./testing.ts')
  return { ...actual, cacheStorage: () => (kept.cache ??= testing.memoryCache()) }
})

const studioUrl = 'https://studio.test'
const info: RunnerConnectInfo = { runner: { slug: 'brave-otter' }, organization: { slug: 'acme' }, studioVersion: '1.0.0' }
const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()))
})

beforeEach(() => {
  vi.clearAllMocks()
  kept.cache = undefined
})

async function seed({ projectRoot, files }: { projectRoot: string; files: Record<string, string> }): Promise<void> {
  for (const [path, value] of Object.entries(files)) {
    await mkdir(dirname(join(projectRoot, path)), { recursive: true })
    await writeFile(join(projectRoot, path), value)
  }
}

// A real project folder, for a test that reads or writes the output on disk.
async function makeProject(files: Record<string, string> = {}): Promise<string> {
  const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-studio-project-'))
  cleanups.push(() => rm(projectRoot, { recursive: true, force: true }))
  await seed({ projectRoot, files })
  return projectRoot
}

function inProject(projectRoot: string): Pick<ConnectRunnerOptions, 'root' | 'loadConfigs'> {
  return { root: projectRoot, loadConfigs: async () => [projectConfig({ projectRoot })] }
}

type Socket = { runner: RunnerApi; token: string; ping: ReturnType<typeof vi.fn>; close: (code: number, reason?: string) => void; closedAt?: number }

// Stands in for Studio: each socket lands in `sockets`, and a test closes it with Studio's code.
function startRunner(overrides: Partial<ConnectRunnerOptions> = {}) {
  const sockets: Array<Socket> = []
  const openRpc: OpenRpc = ({ runner, token }) => {
    const closed = Promise.withResolvers<{ code: number; reason: string }>()
    const ping = vi.fn().mockResolvedValue(undefined)
    const socket: Socket = { runner, token, ping, close: (code, reason = '') => closed.resolve({ code, reason }) }
    sockets.push(socket)
    return {
      studio: { ping },
      opened: Promise.resolve(),
      closed: closed.promise,
      close: () => {
        socket.closedAt ??= Date.now()
        closed.resolve({ code: 1000, reason: '' })
      },
    }
  }
  const shutdown = new AbortController()
  const done = runConnection({
    options: {
      token: 'token',
      studioUrl,
      configPath: 'kubb.config.ts',
      version: '2.0.0',
      root,
      loadConfigs: async () => [projectConfig()],
      signal: shutdown.signal,
      ...overrides,
    },
    openRpc,
  })
  void done.catch(() => {})
  cleanups.push(async () => {
    shutdown.abort()
    await done.catch(() => {})
  })

  return { sockets, shutdown, done }
}

// Starts the loop and finishes the handshake the way Studio does.
async function connectStudio({ connectInfo = info, ...overrides }: Partial<ConnectRunnerOptions> & { connectInfo?: RunnerConnectInfo } = {}) {
  const started = startRunner(overrides)
  await vi.waitFor(() => expect(started.sockets).toHaveLength(1))
  const socket = started.sockets[0]!
  await socket.runner.connect(connectInfo)

  return { ...started, socket, runner: socket.runner }
}

function withHooks(): { hooks: Hookable<KubbHooks>; heard: (name: keyof KubbHooks & string) => ReturnType<typeof vi.fn> } {
  const hooks = new Hookable<KubbHooks>()
  return {
    hooks,
    heard: (name) => {
      const listener = vi.fn()
      hooks.hook(name, listener)
      return listener
    },
  }
}

async function run({ runner, runId, requestedBy }: { runner: RunnerApi; runId: string; requestedBy?: string }) {
  return runner.startGeneration({ run: { id: runId }, config: {}, requestedBy }).result()
}

// A refusal has a diagnostic; an allowed path that does not exist fails as a missing file.
async function readsThrough(harness: AdapterParseOptions['harness'], file: string): Promise<boolean> {
  if (!harness) throw new Error('The adapter got no harness')
  return harness.read(file).then(
    () => true,
    (error: unknown) => !(error instanceof Diagnostics.Error),
  )
}

describe('connectRunner', () => {
  it('opens the runner socket with the bearer token and instance id, and rejects once Studio closes it with 4001', async () => {
    const seen: Array<{ url?: string; headers: IncomingHttpHeaders }> = []
    const server = createServer()
    // Accepts the upgrade, then closes with 4001 the way Studio refuses a token.
    server.on('upgrade', (req, socket) => {
      seen.push({ url: req.url, headers: req.headers })
      const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
      socket.end(Buffer.from([0x88, 0x02, 0x0f, 0xa1]))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo

    try {
      await expect(
        connectRunner({
          token: 'good',
          studioUrl: `http://127.0.0.1:${port}`,
          configPath: 'kubb.config.ts',
          version: '2.0.0',
          root,
          loadConfigs: async () => [projectConfig()],
        }),
      ).rejects.toBeInstanceOf(InvalidRunnerTokenError)
      expect(seen).toStrictEqual([
        { url: '/api/me/socket', headers: expect.objectContaining({ authorization: 'Bearer good', [RUNNER_INSTANCE_HEADER]: expect.any(String) }) },
      ])
    } finally {
      server.close()
    }
  })
})

describe('the handshake', () => {
  it('returns the root, the versions and every permission off when the host granted none', async () => {
    const { runner } = await connectStudio()

    await expect(runner.connect(info)).resolves.toMatchObject({
      root,
      versions: { kubb: '5.0.0-test', runner: '2.0.0' },
      permissions: { allowWrite: false, allowExec: false, allowConfigEdit: false, allowAdd: false, allowRead: false },
    })
  })

  it('reports the installed extensions, and a plugin by the package its manifest is in', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-runner-extensions-'))
    cleanups.push(() => rm(projectRoot, { recursive: true, force: true }))
    const manifest = { kind: 'plugin', name: 'plugin-x', export: 'pluginX', displayName: 'X', description: 'Generates X.' }
    const packageDir = join(projectRoot, 'node_modules/@acme/plugin-x')
    await mkdir(packageDir, { recursive: true })
    await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ devDependencies: { '@acme/plugin-x': '^1.0.0' } }))
    await writeFile(join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/plugin-x', version: '1.2.3' }))
    await writeFile(join(packageDir, 'kubb-extension.json'), JSON.stringify(manifest))
    const barrelManifest = { kind: 'plugin', name: 'plugin-barrel', export: 'pluginBarrel', displayName: 'Barrel', description: 'Writes barrels.' }
    const barrelDir = join(projectRoot, 'node_modules/@kubb/plugin-barrel')
    await mkdir(barrelDir, { recursive: true })
    await writeFile(join(barrelDir, 'package.json'), JSON.stringify({ name: '@kubb/plugin-barrel', version: '9.9.9' }))
    await writeFile(join(barrelDir, 'kubb-extension.json'), JSON.stringify(barrelManifest))
    const plugin = defineExtension({ kind: 'plugin', meta: { name: 'plugin-x' }, hooks: {} })()
    const { runner } = await connectStudio({ root: projectRoot, loadConfigs: async () => [{ ...projectConfig({ projectRoot }), plugins: [plugin] }] })

    const { config } = await runner.connect(info)

    expect(config.configs[0]!.plugins).toStrictEqual([{ name: '@acme/plugin-x', options: {} }])
    // `pnpm test` puts the workspace on NODE_PATH, so Kubb's own extensions may resolve here too.
    expect(config.extensions).toContainEqual({ package: '@acme/plugin-x', version: '1.2.3', manifest })
    // A package that ships with kubb is marked, so Studio offers no `kubb update` for it.
    expect(config.extensions).toContainEqual({ package: '@kubb/plugin-barrel', version: '9.9.9', manifest: barrelManifest, bundled: true })
  })

  it('reports the adapter by the package its manifest is in, with a JSON copy of its options', async () => {
    const { runner } = await connectStudio({ loadConfigs: async () => [projectConfig()] })

    const { config } = await runner.connect(info)

    expect(config.configs[0]!.adapter).toStrictEqual({ name: '@kubb/adapter-oas', options: {} })
  })

  it('reports every entry of a config array, with the credentials left out of a URL input', async () => {
    const pets = { ...projectConfig(), input: 'https://alice:secret@example.com/openapi.json?v=2&token=t1&api_key=k1&X-Amz-Signature=s1#access_token=t2' }
    const admin = { ...projectConfig(), name: 'admin', input: './admin.yaml', output: { path: 'src/admin' } }
    const { runner } = await connectStudio({ loadConfigs: async () => [pets, admin] })

    const { config } = await runner.connect(info)

    const plugins = [{ name: '@kubb/plugin-barrel', options: {} }]
    const adapter = { name: '@kubb/adapter-oas', options: {} }
    expect(config.configs).toStrictEqual([
      { input: 'https://example.com/openapi.json?v=2', output: 'src/gen', outputOptions: { clean: false }, plugins, adapter },
      { name: 'admin', input: './admin.yaml', output: 'src/admin', outputOptions: {}, plugins, adapter },
    ])
  })

  it('keeps the ref and the spec path of a git input, and leaves out its credentials', async () => {
    const input = 'git+https://bot:secret@example.com/api.git?access_token=t1&depth=1#main:specs/openapi.yaml'
    const { runner } = await connectStudio({ loadConfigs: async () => [{ ...projectConfig(), input }] })

    const { config } = await runner.connect(info)

    expect(config.configs[0]!.input).toBe('git+https://example.com/api.git?depth=1#main:specs/openapi.yaml')
  })

  it('announces the connection once per socket, with what Studio sent', async () => {
    const { hooks, heard } = withHooks()
    const connected = heard('studio:connected')
    const { runner } = await connectStudio({ hooks })
    await runner.connect(info)

    await vi.waitFor(() =>
      expect(connected).toHaveBeenCalledExactlyOnceWith({
        ...info,
        url: studioUrl,
        versions: { studio: '1.0.0', kubb: '5.0.0-test', runner: '2.0.0' },
      }),
    )
  })

  it('signs the challenge with the runner key, and only when it has both', async () => {
    const privateKey = generateRunnerKey()
    const challenge = 'c2lnbi1tZS1wbGVhc2Utc3R1ZGlv'
    const withKey = await connectStudio({ privateKey })

    const { signature } = await withKey.runner.connect({ ...info, challenge })
    expect(
      verifyRunnerSignature({ publicKey: getRunnerPublicKey(privateKey), context: RunnerSignatureContext.CONNECT, payload: challenge, signature: signature! }),
    ).toBe(true)
    expect(await withKey.runner.connect(info)).not.toHaveProperty('signature')
    expect(await withKey.runner.connect({ ...info, challenge: 'x'.repeat(1025) })).not.toHaveProperty('signature')

    const withoutKey = await connectStudio()
    expect(await withoutKey.runner.connect({ ...info, challenge })).not.toHaveProperty('signature')
  })

  it('refuses a command Studio sends before connect()', async () => {
    const { sockets } = startRunner({ permissions: { allowRead: true } })
    await vi.waitFor(() => expect(sockets).toHaveLength(1))

    await expect(sockets[0]!.runner.readFiles({ run: { id: 'run-1' }, paths: [] })).rejects.toThrow('Studio must call connect() before any other command')
  })
})

describe('close codes', () => {
  it('reports a rejected token as KUBB_STUDIO_REFUSED with the way to pair again', () => {
    expect(new InvalidRunnerTokenError(studioUrl).diagnostic).toMatchObject({ code: 'KUBB_STUDIO_REFUSED', help: 'Pair again with `kubb studio pair`.' })
  })

  it('rejects with IncompatibleRunnerError when the runner is too old', async () => {
    const { socket, done } = await connectStudio()
    socket.close(RunnerCloseCode.INCOMPATIBLE, 'needs 6.0.0')

    await expect(done).rejects.toThrow(new IncompatibleRunnerError({ studioUrl, detail: 'needs 6.0.0' }))
    // A coded diagnostic, so a host renders it like the pairing errors.
    await expect(done).rejects.toMatchObject({ diagnostic: { code: 'KUBB_STUDIO_INCOMPATIBLE', help: 'Upgrade kubb or the Kubb runner image.' } })
  })

  it.each([
    ['another process took over', RunnerCloseCode.SUPERSEDED],
    ['someone stopped it from Studio', RunnerCloseCode.STOPPED],
  ])('stops quietly when %s', async (_label, code) => {
    const { socket, done, sockets } = await connectStudio()
    socket.close(code)

    await expect(done).resolves.toBeUndefined()
    expect(sockets).toHaveLength(1)
  })

  it('reconnects after an abnormal close', async () => {
    const { hooks, heard } = withHooks()
    const disconnected = heard('studio:disconnected')
    const reconnecting = heard('studio:reconnecting')
    const { socket, sockets } = await connectStudio({ hooks })
    socket.close(1006, 'gone')

    await vi.waitFor(() => expect(sockets).toHaveLength(2))
    expect(disconnected).toHaveBeenCalledWith({ code: 1006, reason: 'gone' })
    expect(reconnecting).toHaveBeenCalledOnce()
  })

  it('reads the token again for every socket, so a refreshed token is the one it reconnects with', async () => {
    let token = 'old-token'
    const { socket, sockets } = await connectStudio({ token: () => token })
    token = 'new-token'
    socket.close(1006, 'gone')

    await vi.waitFor(() => expect(sockets).toHaveLength(2))
    expect(sockets.map((socket) => socket.token)).toStrictEqual(['old-token', 'new-token'])
  })

  it('keeps backing off while sockets close before the handshake, and resets once Studio connects', async () => {
    using _ = vi.spyOn(Math, 'random').mockReturnValue(1)
    const { hooks, heard } = withHooks()
    const reconnecting = heard('studio:reconnecting')
    const { sockets } = startRunner({ hooks, maxRetryDelay: 60_000 })

    await vi.waitFor(() => expect(sockets).toHaveLength(1))
    sockets[0]!.close(1011)
    await vi.waitFor(() => expect(sockets).toHaveLength(2))
    sockets[1]!.close(1011)
    await vi.waitFor(() => expect(sockets).toHaveLength(3))
    await sockets[2]!.runner.connect(info)
    sockets[2]!.close(1006)
    await vi.waitFor(() => expect(sockets).toHaveLength(4))

    expect(reconnecting.mock.calls.map(([{ delayMs }]) => delayMs)).toStrictEqual([1_000, 2_000, 1_000])
  })

  it('closes the socket and resolves on shutdown, without a disconnect report', async () => {
    const { hooks, heard } = withHooks()
    const disconnected = heard('studio:disconnected')
    const { shutdown, done } = await connectStudio({ hooks })
    shutdown.abort()

    await expect(done).resolves.toBeUndefined()
    expect(disconnected).not.toHaveBeenCalled()
  })
})

describe('heartbeat', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('closes the socket once a ping goes unanswered past the timeout, then reconnects', async () => {
    vi.useFakeTimers()
    const { socket, sockets } = await connectStudio({ heartbeatInterval: 1_000 })
    socket.ping.mockReturnValue(new Promise(() => {}))

    await vi.advanceTimersByTimeAsync(1_000 + 9_999)
    expect(socket.ping).toHaveBeenCalledOnce()
    expect(sockets).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(sockets).toHaveLength(2))
  })

  it('waits at least 1000 ms between pings when heartbeatInterval is 0', async () => {
    vi.useFakeTimers()
    const { socket } = await connectStudio({ heartbeatInterval: 0 })
    socket.ping.mockResolvedValue(undefined)

    await vi.advanceTimersByTimeAsync(999)
    expect(socket.ping).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(socket.ping).toHaveBeenCalledOnce()
  })

  it('closes a socket Studio never calls connect() on, then reconnects', async () => {
    vi.useFakeTimers()
    const start = Date.now()
    const { sockets } = startRunner()

    await vi.advanceTimersByTimeAsync(29_999)
    expect(sockets[0]!.closedAt).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1)
    expect(sockets[0]!.closedAt).toBe(start + 30_000)
    await vi.waitFor(() => expect(sockets).toHaveLength(2))
  })

  it('keeps a socket open while connect() is still loading the config', async () => {
    vi.useFakeTimers()
    const loaded = Promise.withResolvers<Array<Config>>()
    const { sockets } = startRunner({ loadConfigs: () => loaded.promise })
    await vi.advanceTimersByTimeAsync(0)
    const connecting = sockets[0]!.runner.connect(info)

    await vi.advanceTimersByTimeAsync(30_000)
    loaded.resolve([projectConfig()])
    await connecting
    expect(sockets[0]!.closedAt).toBeUndefined()
  })

  it('closes the socket when connect() fails after the deadline', async () => {
    vi.useFakeTimers()
    const loaded = Promise.withResolvers<Array<Config>>()
    const { sockets } = startRunner({ loadConfigs: () => loaded.promise })
    await vi.advanceTimersByTimeAsync(0)
    const connecting = sockets[0]!.runner.connect(info)
    void connecting.catch(() => {})

    await vi.advanceTimersByTimeAsync(30_000)
    expect(sockets[0]!.closedAt).toBeUndefined()
    loaded.reject(new Error('Broken config'))

    await expect(connecting).rejects.toThrow('Broken config')
    expect(sockets[0]!.closedAt).toBeDefined()
  })

  it('closes the socket at the deadline when connect() failed before it', async () => {
    vi.useFakeTimers()
    const start = Date.now()
    const { sockets } = startRunner({ loadConfigs: async () => Promise.reject(new Error('Broken config')) })
    await vi.advanceTimersByTimeAsync(0)
    await expect(sockets[0]!.runner.connect(info)).rejects.toThrow('Broken config')

    await vi.advanceTimersByTimeAsync(29_999)
    expect(sockets[0]!.closedAt).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets[0]!.closedAt).toBe(start + 30_000)
  })
})

describe('a managed run', () => {
  it('refuses a file path from Studio on a managed runner, which has no business reading its disk', async () => {
    const { runner } = await connectStudio({ connectInfo: { ...info, managed: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: { input: '/etc/passwd' } }).result()).rejects.toThrow(RunnerMessage.MANAGED_INPUT_KIND)
  })

  it.each([
    ['a git repository over plain http', 'git+http://93.184.216.34/api.git#main:openapi.yaml'],
    ['a git repository on a private address', 'git+https://10.0.0.5/api.git#main:openapi.yaml'],
  ])('refuses %s before it fetches anything', async (_label, input) => {
    const { runner } = await connectStudio({ connectInfo: { ...info, managed: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: { input } }).result()).rejects.toThrow(/https repository URL|not a public address/)
  })

  it('limits the harness of a managed runner to public addresses, and leaves the global fetch alone', async () => {
    const original = globalThis.fetch
    let global: typeof fetch | undefined
    const parse: Adapter['parse'] = async (_source, options) => {
      global = globalThis.fetch
      // What the adapter does for a URL input, or for a `$ref` inside the document.
      await options!.harness!.fetch('http://169.254.169.254/latest/meta-data')
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    }
    const loadConfigs = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
    const { runner } = await connectStudio({ loadConfigs, connectInfo: { ...info, managed: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()).rejects.toThrow('not a public address')
    // The token refresh runs in the same process and posts through the global fetch, so it must not be swapped.
    expect(global).toBe(original)
  })

  it('passes a harness that stays on public hosts to the adapter of a cli runner', async () => {
    let options: AdapterParseOptions | undefined
    const parse: Adapter['parse'] = async (_source, parseOptions) => {
      options = parseOptions
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    }
    const loadConfigs = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
    const { runner } = await connectStudio({ loadConfigs })

    await runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()

    expect(options?.harness?.allows('http://10.0.0.5/pet.yaml')).toBe(false)
  })

  it('keeps the mode a generation started with when Studio connects again during it', async () => {
    let publicOnly: boolean | undefined
    const parse: Adapter['parse'] = async (_source, options) => {
      publicOnly = options?.harness?.allows('http://10.0.0.5/pet.yaml') === false
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    }
    const gate = Promise.withResolvers<void>()
    let calls = 0
    // The second call is the generation's own; the gate holds it while Studio connects again.
    const loadConfigs = async () => {
      if (++calls === 2) await gate.promise
      return [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
    }
    const { runner } = await connectStudio({ loadConfigs, permissions: { allowWrite: true }, connectInfo: { ...info, managed: true } })

    const run = runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()
    await vi.waitFor(() => expect(calls).toBe(2))
    const reply = await runner.connect({ ...info, managed: false })
    gate.resolve()
    await run

    expect(publicOnly).toBe(true)
    // The reply and later commands use the new mode.
    expect(reply.permissions.allowWrite).toBe(true)
  })

  it('refuses a managed input that names a file through a non-http URL', async () => {
    const { runner } = await connectStudio({ connectInfo: { ...info, managed: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: { input: 'C:\\specs\\openapi.yaml' } }).result()).rejects.toThrow(
      RunnerMessage.MANAGED_INPUT_KIND,
    )
  })

  it.each([
    ['a missing run id', { run: { id: '' } }, RunnerMessage.RUN_REQUIRED],
    ['a run id that is not a string', { run: { id: 42 } }, RunnerMessage.RUN_REQUIRED],
    ['a runId, as a Studio from before run.id sends', { runId: 'run-1' }, RunnerMessage.RUN_REQUIRED],
    ['plugins that are not a list', { run: { id: 'run-1' }, config: { plugins: 'plugin-ts' } }, RunnerMessage.CONFIG_PATCH_INVALID],
  ])('refuses %s before it generates', async (_label, input, message) => {
    const { runner } = await connectStudio()

    await expect(runner.startGeneration({ config: {}, ...input } as unknown as GenerateInput).result()).rejects.toThrow(message)
  })

  it('generates a managed runner from the spec Studio sends instead of warning that it is ignored', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('kubb:warn')
    const { runner } = await connectStudio({ hooks, connectInfo: { ...info, managed: true } })

    await runner.startGeneration({ run: { id: 'run-1' }, config: { input: 'openapi: 3.1.0' } }).result()
    expect(warn).not.toHaveBeenCalled()
  })

  it('lets a managed runner read $ref files inside its git checkout, and nowhere else', async () => {
    vi.mocked(checkoutGitInput).mockResolvedValueOnce({ path: '/checkout/specs/openapi.yaml', dir: '/checkout', dispose: async () => {} })
    let harness: AdapterParseOptions['harness']
    const parse = vi.fn(async (_source: unknown, options?: AdapterParseOptions) => {
      harness = options?.harness
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    })
    const loadConfigs = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
    const { runner } = await connectStudio({ loadConfigs, connectInfo: { ...info, managed: true } })

    await runner.startGeneration({ run: { id: 'run-1' }, config: { input: 'git+https://example.com/api.git#main:specs/openapi.yaml' } }).result()

    expect(parse).toHaveBeenCalledWith({ type: 'path', path: '/checkout/specs/openapi.yaml' }, expect.anything())
    await expect(readsThrough(harness, '/checkout/specs/pet.yaml')).resolves.toBe(true)
    await expect(readsThrough(harness, join(root, 'pet.yaml'))).resolves.toBe(false)
  })

  it('lets a project runner reach the input of every config entry, which sharing schemas parses', async () => {
    let harness: AdapterParseOptions['harness']
    const parse = vi.fn(async (_source: unknown, options?: AdapterParseOptions) => {
      harness = options?.harness
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    })
    const loadConfigs = async () => [
      { ...projectConfig(), adapter: createMockedAdapter({ parse }) },
      { ...projectConfig(), name: 'stores', input: 'http://10.0.0.5:3001/openapi.json' },
    ]
    const { runner } = await connectStudio({ loadConfigs })

    await runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()

    expect(harness?.allows('http://10.0.0.5:3001/openapi.json')).toBe(true)
    expect(harness?.allows('http://10.0.0.5/openapi.json')).toBe(false)
  })

  it('checks a managed runner out of its config git input on public addresses only', async () => {
    const loadConfigs = async () => [{ ...projectConfig(), input: 'git+http://10.0.0.5:8080/api.git#main:openapi.yaml' }]
    const { runner } = await connectStudio({ loadConfigs, connectInfo: { ...info, managed: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()).rejects.toThrow(/https repository URL|not a public address/)
  })

  it.each([
    ['a managed runner with local file refs off', {}, { managed: true }, {}, { inside: false, outside: false }],
    ['a host-declared managed runner with local file refs off', { runnerType: 'managed' as const }, {}, {}, { inside: false, outside: false }],
    ['a project runner with local file refs inside its root', {}, {}, {}, { inside: true, outside: false }],
  ])('parses the spec of %s', async (_label, options, kind, config, expected) => {
    let harness: AdapterParseOptions['harness']
    const parse = vi.fn(async (_source: unknown, parseOptions?: AdapterParseOptions) => {
      harness = parseOptions?.harness
      return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
    })
    const loadConfigs = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
    const { runner } = await connectStudio({ ...options, loadConfigs, connectInfo: { ...info, ...kind } })

    await runner.startGeneration({ run: { id: 'run-1' }, config }).result()

    await expect(readsThrough(harness, join(root, 'pet.yaml'))).resolves.toBe(expected.inside)
    await expect(readsThrough(harness, '/kubb-outside/pet.yaml')).resolves.toBe(expected.outside)
  })
})

it('ignores a security option Studio sends with a generation', async () => {
  let harness: AdapterParseOptions['harness']
  const parse = vi.fn(async (_source: unknown, parseOptions?: AdapterParseOptions) => {
    harness = parseOptions?.harness
    return { node: ast.factory.createInput({ operations: [], meta: { title: 'Pets' } }), document: null }
  })
  const loadConfigs = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse }) }]
  const { runner } = await connectStudio({ loadConfigs })
  const config = { security: { read: true, net: true } }

  await runner.startGeneration({ run: { id: 'run-1' }, config: config as never }).result()

  expect(harness?.allows('http://10.0.0.5/pet.yaml')).toBe(false)
})

describe('installExtension', () => {
  const granted = { allowAdd: true, allowUpdate: true, allowConfigEdit: true }
  const exec = (exitCode: number | undefined, stdout = '', stderr = '') => x.mockResolvedValueOnce({ stdout, stderr, exitCode })

  it('runs kubb add with the id and the config path, without a shell, and reports the command', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const { runner } = await connectStudio({ hooks, permissions: granted, kubbBin: '/bin/kubb.js' })
    exec(0, 'added 1 package')

    await expect(runner.installExtension({ id: 'plugin-zod', requestedBy: 'Ada' })).resolves.toStrictEqual({ installed: true })
    expect(x).toHaveBeenCalledWith(
      process.execPath,
      ['/bin/kubb.js', 'add', 'plugin-zod', '--yes', '--config', join(root, 'kubb.config.ts')],
      expect.objectContaining({ nodeOptions: expect.objectContaining({ cwd: root }) }),
    )
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ command: 'installExtension', info: 'installed plugin-zod', requestedBy: 'Ada' }))
  })

  it('hands back the end of the output when kubb add fails', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    exec(1, 'Reading the registry\nNo extension named plugin-nope')

    await expect(runner.installExtension({ id: 'plugin-nope' })).resolves.toStrictEqual({
      installed: false,
      reason: 'Reading the registry\nNo extension named plugin-nope',
    })
  })

  it('reports the extension as installed, with the output, when only its runtime libraries failed', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const output = 'Could not install zod@^4.0.0: network error\n! Plugin configured; runtime libraries missing\n  Finished in 2.1s'
    exec(1, output)

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: true, reason: output })
  })

  it('reads the verdict from all of stdout when stderr fills the output it reports', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const stdout = 'Could not install zod@^4.0.0: network error\n! Plugin configured; runtime libraries missing\n  Finished in 2.1s'
    exec(1, stdout, Array.from({ length: 25 }, (_, index) => `npm warn deprecated package-${index}`).join('\n'))

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toMatchObject({ installed: true, reason: expect.not.stringContaining('Finished in') })
  })

  it('reports a failed install when only a description printed before the verdict mentions the runtime libraries', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const output = '  plugin-zod  Plugin configured; runtime libraries missing\nnpm ERR! network\n✗ Add failed\n  Finished in 2.1s'
    exec(1, output)

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: false, reason: output })
  })

  it('holds off a save and a second install while kubb add runs, and ends the child when the socket closes', async () => {
    const { runner, socket } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const started = Promise.withResolvers<AbortSignal>()
    const child = Promise.withResolvers<{ stdout: string; stderr: string; exitCode: number | undefined }>()
    x.mockImplementationOnce((_file: string, _args: Array<string>, options: { signal: AbortSignal }) => {
      started.resolve(options.signal)
      return child.promise
    })
    const install = runner.installExtension({ id: 'plugin-zod' })
    const signal = await started.promise

    const edit: ConfigEdit = { operation: ConfigEditOperation.DISABLE_PLUGIN, config: 0, plugin: '@kubb/plugin-ts' }
    await expect(runner.saveConfig({ edits: [edit] })).resolves.toMatchObject({
      outcomes: [{ applied: false, reason: RunnerMessage.INSTALL_IN_PROGRESS }],
    })
    await expect(runner.installExtension({ id: 'plugin-msw' })).resolves.toMatchObject({
      installed: false,
      reason: RunnerMessage.INSTALL_IN_PROGRESS,
    })
    await expect(runner.updateExtensions({})).resolves.toMatchObject({ updated: false, reason: RunnerMessage.INSTALL_IN_PROGRESS })
    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()).rejects.toThrow(RunnerMessage.INSTALL_IN_PROGRESS)

    socket.close(1006)
    await vi.waitFor(() => expect(signal.aborted).toBe(true))
    child.resolve({ stdout: '', stderr: '', exitCode: undefined })
    await expect(install).resolves.toStrictEqual({ installed: false, reason: 'kubb add exited with a signal' })
  })

  it('runs kubb update with the ids and --yes, and reports the command', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const { runner } = await connectStudio({ hooks, permissions: granted, kubbBin: '/bin/kubb.js' })
    exec(0, 'Update complete')

    await expect(runner.updateExtensions({ ids: ['plugin-zod'], requestedBy: 'Ada' })).resolves.toStrictEqual({ updated: true })
    expect(x).toHaveBeenCalledWith(
      process.execPath,
      ['/bin/kubb.js', 'update', 'plugin-zod', '--yes'],
      expect.objectContaining({ nodeOptions: expect.objectContaining({ cwd: root }) }),
    )
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ command: 'updateExtensions', info: 'updated plugin-zod', requestedBy: 'Ada' }))
  })

  it('updates every extension without ids, and hands back the output when kubb update fails', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    exec(1, 'npm ERR! network')

    await expect(runner.updateExtensions({})).resolves.toStrictEqual({ updated: false, reason: 'npm ERR! network' })
    expect(x).toHaveBeenCalledWith(process.execPath, ['/bin/kubb.js', 'update', '--yes'], expect.anything())
  })

  it('reports the extensions as updated, with the output, when only their runtime libraries failed', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const output = 'Could not install zod@^4.0.0: network error\n! Extensions updated; runtime libraries missing\n  Finished in 2.1s'
    exec(1, output)

    await expect(runner.updateExtensions({})).resolves.toStrictEqual({ updated: true, reason: output })
  })

  it('refuses an update without allowUpdate or with an id that is not a registry id, and needs no other permission', async () => {
    const { runner } = await connectStudio({ permissions: { ...granted, allowUpdate: false }, kubbBin: '/bin/kubb.js' })
    await expect(runner.updateExtensions({})).resolves.toMatchObject({
      updated: false,
      reason: RunnerMessage.UPDATE_NOT_ALLOWED,
      permission: RunnerPermission.UPDATE,
    })

    const { runner: updateOnly } = await connectStudio({ permissions: { allowUpdate: true }, kubbBin: '/bin/kubb.js' })
    exec(0, 'Update complete')
    await expect(updateOnly.updateExtensions({})).resolves.toStrictEqual({ updated: true })
    // A message without a body updates everything, like an empty one, instead of throwing.
    exec(0, 'Update complete')
    await expect(updateOnly.updateExtensions(null as never)).resolves.toStrictEqual({ updated: true })
    x.mockClear()

    const { runner: allowed } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    await expect(allowed.updateExtensions({ ids: ['--dry-run'] })).resolves.toMatchObject({
      updated: false,
      reason: RunnerMessage.REGISTRY_ID_INVALID,
    })
    expect(x).not.toHaveBeenCalled()
  })

  it('runs kubb remove with the id and the config path, and reports the command', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const { runner } = await connectStudio({ hooks, permissions: { allowRemove: true, allowConfigEdit: true }, kubbBin: '/bin/kubb.js' })
    exec(0, 'Removed plugin-zod')

    await expect(runner.removeExtension({ id: 'plugin-zod', requestedBy: 'Ada' })).resolves.toStrictEqual({ removed: true })
    expect(x).toHaveBeenCalledWith(
      process.execPath,
      ['/bin/kubb.js', 'remove', 'plugin-zod', '--yes', '--config', join(root, 'kubb.config.ts')],
      expect.objectContaining({ nodeOptions: expect.objectContaining({ cwd: root }) }),
    )
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ command: 'removeExtension', info: 'removed plugin-zod', requestedBy: 'Ada' }))
  })

  it('refuses a remove without allowRemove, or with an id that is not a registry id', async () => {
    const { runner: noRemove } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    await expect(noRemove.removeExtension({ id: 'plugin-zod' })).resolves.toMatchObject({
      removed: false,
      reason: RunnerMessage.REMOVE_NOT_ALLOWED,
      permission: RunnerPermission.REMOVE,
    })

    const { runner: allowed } = await connectStudio({ permissions: { allowRemove: true }, kubbBin: '/bin/kubb.js' })
    await expect(allowed.removeExtension({ id: '--yes' })).resolves.toMatchObject({ removed: false, reason: RunnerMessage.REGISTRY_ID_INVALID })
    expect(x).not.toHaveBeenCalled()
  })

  it('removes with allowRemove alone, without allowConfigEdit', async () => {
    const { runner } = await connectStudio({ permissions: { allowRemove: true }, kubbBin: '/bin/kubb.js' })
    exec(0, 'Removed plugin-zod')

    await expect(runner.removeExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ removed: true })
  })

  it('reports a kubb add that could not run instead of throwing', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    x.mockRejectedValueOnce(new Error('spawn ENOENT'))

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: false, reason: 'kubb add did not run: spawn ENOENT' })
  })

  it('holds off an install, a second save and a generation while a save is still writing the config', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    const edit: ConfigEdit = { operation: ConfigEditOperation.DISABLE_PLUGIN, config: 0, plugin: '@kubb/plugin-ts' }
    const save = runner.saveConfig({ edits: [edit] })

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: false, reason: RunnerMessage.SAVE_IN_PROGRESS })
    await expect(runner.saveConfig({ edits: [edit] })).resolves.toMatchObject({ outcomes: [{ applied: false, reason: RunnerMessage.SAVE_IN_PROGRESS }] })
    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()).rejects.toThrow(RunnerMessage.SAVE_IN_PROGRESS)
    await expect(save).resolves.toMatchObject({ outcomes: [{ edit }] })
    expect(x).not.toHaveBeenCalled()
  })

  it('lets the next command through once a failed install has settled', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })
    exec(1, 'npm ERR! network')
    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toMatchObject({ installed: false, reason: 'npm ERR! network' })

    exec(0, 'added 1 package')
    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: true })
  })

  it('refuses without allowAdd, naming the permission, and runs nothing', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const { runner } = await connectStudio({ hooks, permissions: { allowConfigEdit: true }, kubbBin: '/bin/kubb.js' })

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({
      installed: false,
      reason: RunnerMessage.ADD_NOT_ALLOWED,
      permission: RunnerPermission.ADD,
    })
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ permission: 'allowAdd' }))
    expect(x).not.toHaveBeenCalled()
  })

  it('installs with allowAdd alone, without allowConfigEdit', async () => {
    const { runner } = await connectStudio({ permissions: { allowAdd: true }, kubbBin: '/bin/kubb.js' })
    exec(0, 'added 1 package')

    await expect(runner.installExtension({ id: 'plugin-zod' })).resolves.toStrictEqual({ installed: true })
  })

  it('refuses an id that is not a registry id before it can become an argument', async () => {
    const { runner } = await connectStudio({ permissions: granted, kubbBin: '/bin/kubb.js' })

    await expect(runner.installExtension({ id: '--allow-exec' })).resolves.toMatchObject({ reason: RunnerMessage.REGISTRY_ID_INVALID })
    await expect(runner.installExtension(null as never)).resolves.toMatchObject({ reason: RunnerMessage.REGISTRY_ID_INVALID })
    expect(x).not.toHaveBeenCalled()
  })
})

describe('generation reports', () => {
  async function events(run: GenerationRun) {
    const seen: Array<{ type: string; data: unknown }> = []
    const reader = (await run.events()).getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) return seen
      seen.push({ type: value.type, data: value.data })
    }
  }

  it('tells Studio, through the event stream, that a project runner ignored its spec', async () => {
    const { runner } = await connectStudio()

    const run = runner.startGeneration({ run: { id: 'run-1' }, config: { input: 'openapi: 3.1.0' } })
    const [seen] = await Promise.all([events(run), run.result()])

    expect(seen).toContainEqual({
      type: 'kubb:message',
      data: { level: 'warn', message: 'Ignored the spec from Studio: generating from a Studio spec is only available to a managed runner', info: undefined },
    })
  })

  it('reports a plugin Studio asked for that cannot be loaded to the host as well', async () => {
    const { hooks, heard } = withHooks()
    const error = heard('kubb:error')
    const { runner } = await connectStudio({ hooks })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: { plugins: [{ name: 'not-a-plugin' }] } }).result()).rejects.toThrow(
      'is not an installed Kubb plugin',
    )
    expect(error).toHaveBeenCalledWith({ error: expect.objectContaining({ message: expect.stringContaining('is not an installed Kubb plugin') }) })
  })

  it('refuses an output path from Studio outside the output folder before anything is written', async () => {
    const { hooks, heard } = withHooks()
    const error = heard('kubb:error')
    const projectRoot = await makeProject()
    const { runner } = await connectStudio({ ...inProject(projectRoot), hooks, permissions: { allowWrite: true } })
    const output = { path: '../../outside/authorized_keys' }

    await expect(
      runner.startGeneration({ run: { id: 'run-1' }, config: { plugins: [{ name: '@kubb/plugin-ts', options: { output } }] } }).result(),
    ).rejects.toThrow(`Plugin "plugin-ts" would write to "${resolve(projectRoot, 'outside/authorized_keys')}", outside the output folder`)
    expect(error).toHaveBeenCalledOnce()
    expect(await readdir(projectRoot)).toStrictEqual([])
  })
})

describe('a config array', () => {
  const configs = () => [projectConfig(), { ...projectConfig({ content: 'export const admin = 1' }), name: 'admin' }]

  it('generates from the entry Studio names, by position or by name, and the first one otherwise', async () => {
    const { runner } = await connectStudio({ loadConfigs: async () => configs(), permissions: { allowRead: true } })
    const content = async (runId: string, config?: ConfigRef) => {
      await runner.startGeneration({ run: { id: runId }, config: { config } }).result()
      return (await runner.readFiles({ run: { id: runId }, paths: ['src/gen/pet.ts'], limit: 10 })).files['src/gen/pet.ts']
    }

    await expect(content('run-1')).resolves.toBe('export const pet = 1\n')
    await expect(content('run-2', 1)).resolves.toBe('export const admin = 1\n')
    await expect(content('run-3', 'admin')).resolves.toBe('export const admin = 1\n')
  })

  it('refuses an entry the file does not have', async () => {
    const { runner } = await connectStudio({ loadConfigs: async () => configs() })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: { config: 'billing' } }).result()).rejects.toThrow(RunnerMessage.CONFIG_ENTRY_NOT_FOUND)
  })
})

describe('readFiles', () => {
  it('refuses to read when the host did not grant allowRead, and names the permission for the host', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const { runner } = await connectStudio({ hooks })

    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: ['src/gen/pet.ts'] })).rejects.toThrow(RunnerMessage.READ_NOT_ALLOWED)
    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: ['src/gen/pet.ts'] })).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_STUDIO_COMMAND_REFUSED' },
    })
    expect(warn).toHaveBeenCalledWith({ message: expect.stringContaining('not granted'), permission: 'allowRead' })
  })

  it('returns only the paths the run produced, paged with their line count, so a request cannot escape the output', async () => {
    const { runner } = await connectStudio({ permissions: { allowRead: true } })
    await run({ runner, runId: 'run-1' })

    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: ['../../etc/passwd', 'src/gen/pet.ts'], limit: 10 })).resolves.toStrictEqual({
      files: { 'src/gen/pet.ts': 'export const pet = 1\n' },
      pages: { 'src/gen/pet.ts': { nextCursor: null, totalLines: 2 } },
    })
  })

  it('refuses a page longer than the maximum', async () => {
    const { runner } = await connectStudio({ permissions: { allowRead: true } })
    await run({ runner, runId: 'run-1' })

    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: ['src/gen/pet.ts'], cursor: 0, limit: MAX_PAGE_LINES + 1 })).rejects.toThrow(
      RunnerMessage.INVALID_PAGE,
    )
  })

  it.each([
    ['no run id', { run: { id: '' }, paths: ['src/gen/pet.ts'] }, RunnerMessage.FILE_REQUEST_INVALID],
    ['paths that are not an array', { run: { id: 'run-1' }, paths: 'src/gen/pet.ts' }, RunnerMessage.FILE_REQUEST_INVALID],
    [
      'too many paths',
      { run: { id: 'run-1' }, paths: Array.from({ length: MAX_FILES_PER_REQUEST + 1 }, (_, index) => `src/gen/${index}.ts`) },
      RunnerMessage.TOO_MANY_FILES,
    ],
  ])('refuses a request with %s', async (_label, input, message) => {
    const { runner } = await connectStudio({ permissions: { allowRead: true } })

    // The socket carries any value, so a malformed request reaches the method despite its types.
    await expect(runner.readFiles(input as never)).rejects.toThrow(message)
  })
})

describe('a null input from the peer', () => {
  it('refuses it on readInput, readFiles and saveConfig instead of throwing a TypeError', async () => {
    const { runner } = await connectStudio({ permissions: { allowRead: true, allowReadInput: true, allowConfigEdit: true } })

    // The socket carries any value, so `null` reaches the methods despite their types.
    await expect(runner.readInput(null as never)).rejects.toThrow(RunnerMessage.RUN_REQUIRED)
    await expect(runner.readFiles(null as never)).rejects.toThrow(RunnerMessage.FILE_REQUEST_INVALID)
    await expect(runner.saveConfig(null as never)).resolves.toStrictEqual({ outcomes: [], changed: false })
  })
})

describe('readInput', () => {
  const input = ast.factory.createInput({
    operations: [ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets' })],
    meta: { title: 'Pet store' },
  })
  /** A project config whose adapter parses to `input`. */
  const withInput = async () => [{ ...projectConfig(), adapter: createMockedAdapter({ parse: async () => ({ node: input, document: null }) }) }]

  it('refuses to read when the host did not grant allowReadInput, and names the permission for the host', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const { runner } = await connectStudio({ hooks })

    await expect(runner.readInput({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.READ_INPUT_NOT_ALLOWED)
    expect(warn).toHaveBeenCalledWith({ message: expect.stringContaining('not granted'), permission: 'allowReadInput' })
  })

  it('returns the AST the run parsed, also after the runner restarts, and refuses a run it does not keep', async () => {
    const first = await connectStudio({ permissions: { allowReadInput: true }, loadConfigs: withInput })
    await run({ runner: first.runner, runId: 'run-1' })

    const { runner } = await connectStudio({ permissions: { allowReadInput: true } })

    await expect(runner.readInput({ run: { id: 'run-1' } })).resolves.toStrictEqual({ input: JSON.parse(JSON.stringify(input)) })
    await expect(runner.readInput({ run: { id: 'run-unknown' } })).rejects.toThrow(RunnerMessage.GENERATION_GONE)
  })

  it('keeps no input for a run without allowReadInput, so a later grant finds none, not even an earlier one with the same id', async () => {
    const first = await connectStudio({ permissions: { allowReadInput: true }, loadConfigs: withInput })
    await run({ runner: first.runner, runId: 'run-1' })
    const rerun = await connectStudio({ loadConfigs: withInput })
    await run({ runner: rerun.runner, runId: 'run-1' })

    const { runner } = await connectStudio({ permissions: { allowReadInput: true } })

    await expect(runner.readInput({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.NO_INPUT)
  })
})

describe('readDocument', () => {
  const document = { openapi: '3.1.0', info: { title: 'Pet store', version: '1.0.0' }, paths: {} }
  /** A project config whose adapter parses `document`. */
  const withDocument = async () => [
    { ...projectConfig(), adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document, sources: [] }) }) },
  ]

  it('refuses to read when the host did not grant allowReadInput, and names the permission for the host', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const { runner } = await connectStudio({ hooks })

    await expect(runner.readDocument({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.READ_INPUT_NOT_ALLOWED)
    expect(warn).toHaveBeenCalledWith({ message: expect.stringContaining('not granted'), permission: 'allowReadInput' })
  })

  it('returns the document the run generated from, also after the runner restarts, and refuses a run it does not keep', async () => {
    const first = await connectStudio({ permissions: { allowReadInput: true }, loadConfigs: withDocument })
    await run({ runner: first.runner, runId: 'run-1' })

    const { runner } = await connectStudio({ permissions: { allowReadInput: true } })

    await expect(runner.readDocument({ run: { id: 'run-1' } })).resolves.toStrictEqual({ document })
    await expect(runner.readDocument({ run: { id: 'run-unknown' } })).rejects.toThrow(RunnerMessage.GENERATION_GONE)
  })

  it('keeps no document for a run without allowReadInput, so a later grant finds none', async () => {
    const first = await connectStudio({ loadConfigs: withDocument })
    await run({ runner: first.runner, runId: 'run-1' })

    const { runner } = await connectStudio({ permissions: { allowReadInput: true } })

    await expect(runner.readDocument({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.NO_DOCUMENT)
  })

  it('refuses a run whose adapter kept no document', async () => {
    const { runner } = await connectStudio({ permissions: { allowReadInput: true } })
    await run({ runner, runId: 'run-1' })

    await expect(runner.readDocument({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.NO_DOCUMENT)
  })

  it('refuses a document over MAX_DOCUMENT_BYTES', async () => {
    const large = { ...document, info: { ...document.info, description: 'x'.repeat(MAX_DOCUMENT_BYTES) } }
    const { runner } = await connectStudio({
      permissions: { allowReadInput: true },
      loadConfigs: async () => [
        { ...projectConfig(), adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput(), document: large, sources: [] }) }) },
      ],
    })
    await run({ runner, runId: 'run-1' })

    await expect(runner.readDocument({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.DOCUMENT_TOO_LARGE)
  })
})

describe('kept generations', () => {
  it('fingerprints every file in the run result, and writes nothing to the project without allowWrite', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const projectRoot = await makeProject()
    const { runner } = await connectStudio({ ...inProject(projectRoot), hooks, permissions: { allowRead: true } })

    const result = await run({ runner, runId: 'run-1', requestedBy: 'Stijn' })

    expect(result.hashes).toStrictEqual({ 'src/gen/pet.ts': expect.stringMatching(/^[0-9a-f]{16}$/) })
    expect(await readdir(projectRoot)).toStrictEqual([])
    expect(command).toHaveBeenCalledWith({ command: 'generate', info: '1 plugin, not written to the project', requestedBy: 'Stijn' })
  })

  it('writes the output to the project with allowWrite, and fingerprints it the same as a run that wrote nothing', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const projectRoot = await makeProject()
    const unwritten = await connectStudio({ ...inProject(await makeProject()), permissions: { allowRead: true } })
    const { runner } = await connectStudio({ ...inProject(projectRoot), hooks, permissions: { allowRead: true, allowWrite: true } })

    const result = await run({ runner, runId: 'run-1', requestedBy: 'Stijn' })

    expect(await readFile(join(projectRoot, 'src/gen/pet.ts'), 'utf8')).toBe('export const pet = 1\n')
    expect(result.hashes).toStrictEqual((await run({ runner: unwritten.runner, runId: 'run-1' })).hashes)
    expect(command).toHaveBeenCalledWith({ command: 'generate', info: '1 plugin, written to disk', requestedBy: 'Stijn' })
  })

  it('reports the Kubb version and the installed Kubb packages of every run', async () => {
    const { runner } = await connectStudio()

    const result = await run({ runner, runId: 'run-1' })

    expect(result.versions).toStrictEqual({ kubb: '5.0.0-test', packages: expect.any(Object) })
    expect(result.changes).toBeUndefined()
  })
})

describe('a dry run', () => {
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

  it('writes nothing with allowWrite, and reports what it would change on disk', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'export const pet = 0\n' })
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const { runner } = await connectStudio({ ...inProject(projectRoot), hooks, permissions: { allowWrite: true, allowRead: true } })

    const result = await runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true, requestedBy: 'Stijn' }).result()

    expect(result.changes).toStrictEqual([{ path: 'src/gen/pet.ts', status: 'modified', additions: 1, deletions: 1 }])
    expect(await readFile(join(projectRoot, 'src/gen/pet.ts'), 'utf8')).toBe('export const pet = 0\n')
    expect(await readdir(projectRoot)).toStrictEqual(['src'])
    expect(command).toHaveBeenCalledWith({ command: 'generate', info: '1 plugin, dry run, nothing written', requestedBy: 'Stijn' })
  })

  it('runs no formatter, linter or post-generate command, and stays out of the kept generations', async () => {
    const { runner } = await connectStudio({
      permissions: { allowWrite: true, allowRead: true, allowExec: true, allowReadInput: true },
      loadConfigs: async () => [{ ...projectConfig(), output: { path: 'src/gen', format: 'prettier', lint: 'eslint', postGenerate: ['echo done'] } } as Config],
    })

    const result = await runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true }).result()

    expect(result.hashes).toStrictEqual({ 'src/gen/pet.ts': expect.stringMatching(/^[0-9a-f]{16}$/) })
    expect(x).not.toHaveBeenCalled()
    await expect(runner.readInput({ run: { id: 'run-1' } })).rejects.toThrow(RunnerMessage.GENERATION_GONE)
  })

  it('reports no change for a file the formatter rewrote when kubb-lock.json records it', async () => {
    const { hooks } = withHooks()
    let source = ''
    hooks.hook('kubb:file:processed', ({ source: printed }) => {
      source = printed
    })
    const projectRoot = await makeProject()
    const { runner } = await connectStudio({ ...inProject(projectRoot), hooks, permissions: { allowWrite: true, allowRead: true } })
    await runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true }).result()
    const formatted = 'export const pet = 1;\n'
    await seed({
      projectRoot,
      files: {
        'src/gen/pet.ts': formatted,
        'kubb-lock.json': JSON.stringify({ lockfileVersion: 1, files: { 'src/gen/pet.ts': { source: sha256(source), output: sha256(formatted) } } }),
      },
    })

    const result = await runner.startGeneration({ run: { id: 'run-2' }, config: {}, dryRun: true }).result()

    expect(source).not.toBe('')
    expect(result.changes).toStrictEqual([])
  })

  it('reports a new file as added and, with output.clean, a file it no longer generates as deleted', async () => {
    const projectRoot = await makeProject({
      'src/gen/old.ts': 'export const old = 1\nexport const older = 2\n',
      'src/gen/node_modules/pkg/index.js': 'module.exports = 1\n',
    })
    const { runner } = await connectStudio({
      root: projectRoot,
      permissions: { allowWrite: true, allowRead: true },
      loadConfigs: async () => [{ ...projectConfig({ projectRoot }), output: { path: 'src/gen', clean: true } } as Config],
    })

    const result = await runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true }).result()

    expect(result.changes).toStrictEqual([
      { path: 'src/gen/node_modules/pkg/index.js', status: 'deleted', additions: 0, deletions: 1 },
      { path: 'src/gen/old.ts', status: 'deleted', additions: 0, deletions: 2 },
      { path: 'src/gen/pet.ts', status: 'added', additions: 1, deletions: 0 },
    ])
    expect(await readFile(join(projectRoot, 'src/gen/old.ts'), 'utf8')).toBe('export const old = 1\nexport const older = 2\n')
  })

  it('reports no change when the file on disk already holds what Kubb generates', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'export const pet = 1\n' })
    const { runner } = await connectStudio({ ...inProject(projectRoot), permissions: { allowWrite: true, allowRead: true } })

    const result = await runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true }).result()

    expect(result.changes).toStrictEqual([])
  })

  it('refuses without allowRead, since its changes describe the files on disk', async () => {
    const { runner } = await connectStudio({ permissions: { allowWrite: true } })

    await expect(runner.startGeneration({ run: { id: 'run-1' }, config: {}, dryRun: true }).result()).rejects.toThrow(RunnerMessage.READ_NOT_ALLOWED)
  })
})

describe('current disk output', () => {
  it('opens the existing output without running the generator or changing the files', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'on disk\n', 'src/gen/empty.ts': '', 'src/other.ts': 'not output' })
    const { hooks, heard } = withHooks()
    const generationStarted = heard('kubb:build:start')
    const { runner } = await connectStudio({ ...inProject(projectRoot), permissions: { allowRead: true }, hooks })
    const output = (await runner.connect(info)).config.configs[0]!.disk

    expect(output?.files.toSorted()).toStrictEqual(['src/gen/empty.ts', 'src/gen/pet.ts'])
    await expect(runner.readFiles({ run: { id: output!.run.id }, paths: ['src/gen/pet.ts', 'src/gen/empty.ts', 'src/other.ts'] })).resolves.toStrictEqual({
      files: { 'src/gen/pet.ts': 'on disk\n', 'src/gen/empty.ts': '' },
    })
    expect(generationStarted).not.toHaveBeenCalled()
    expect(await readFile(join(projectRoot, 'src/gen/pet.ts'), 'utf8')).toBe('on disk\n')
  })

  it('keeps the initial output immutable after local edits', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'first' })
    const { runner } = await connectStudio({ ...inProject(projectRoot), permissions: { allowRead: true } })
    const output = (await runner.connect(info)).config.configs[0]!.disk
    await seed({ projectRoot, files: { 'src/gen/pet.ts': 'second' } })
    await expect(runner.readFiles({ run: { id: output!.run.id }, paths: ['src/gen/pet.ts'] })).resolves.toStrictEqual({
      files: { 'src/gen/pet.ts': 'first' },
    })
  })

  it('omits the disk output without read permission', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'private' })
    const { runner } = await connectStudio(inProject(projectRoot))

    expect((await runner.connect(info)).config.configs[0]!.disk).toBeUndefined()
  })

  it('does not list the project when the output path is the root', async () => {
    const projectRoot = await makeProject({ 'src/gen/pet.ts': 'private' })
    const { runner } = await connectStudio({
      root: projectRoot,
      permissions: { allowRead: true },
      loadConfigs: async () => [{ ...projectConfig({ projectRoot }), output: { path: '.' } }],
    })

    expect((await runner.connect(info)).config.configs[0]!.disk).toBeUndefined()
  })
})

describe('saveConfig', () => {
  it('refuses every edit when the host did not grant allowConfigEdit', async () => {
    const { runner } = await connectStudio()
    const edits = [{ operation: ConfigEditOperation.REMOVE_OPTION, plugin: '@kubb/plugin-ts', path: ['enumType'] }] satisfies Array<ConfigEdit>

    await expect(runner.saveConfig({ edits })).resolves.toStrictEqual({
      outcomes: [{ edit: edits[0], applied: false, reason: RunnerMessage.CONFIG_EDIT_NOT_ALLOWED }],
      changed: false,
    })
  })

  async function projectWithConfig() {
    const project = await mkdtemp(join(tmpdir(), 'kubb-save-input-'))
    cleanups.push(() => rm(project, { recursive: true, force: true }))
    await writeFile(join(project, 'kubb.config.ts'), `export default defineConfig({\n  input: './sample.yaml',\n  plugins: [],\n})\n`)
    return project
  }

  it('keeps a pasted spec in openapi.yaml and points input there', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({ outcomes: [{ edit, applied: true }], changed: true })
    expect(await read(join(project, 'openapi.yaml'))).toBe('openapi: 3.1.0\n')
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './openapi.yaml',`)
  })

  it('writes no spec file the peer names, with only allowInputEdit', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({ root: project, permissions: { allowInputEdit: true } })
    const edit = {
      operation: ConfigEditOperation.SET_INPUT,
      input: 'https://93.184.216.34/openapi.yaml',
      document: { fileName: '../sibling.txt', text: 'overwrite' },
    } as ConfigEdit

    await runner.saveConfig({ edits: [edit] })
    await expect(read(join(project, '..', 'sibling.txt'))).rejects.toThrow()
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: 'https://93.184.216.34/openapi.yaml',`)
  })

  it.each([
    ['refuses a file input outside the project', '../../home/kubb/.ssh/id_rsa', false],
    ['refuses a drive-letter input outside the project', 'C:/../../home/kubb/.ssh/id_rsa', false],
    ['saves a file input inside the project', './specs/petstore.yaml', true],
    ['refuses a URL input on a private address', 'http://169.254.169.254/latest/meta-data', false],
    ['refuses a single-slash URL input on a private address', 'http:/127.0.0.1:3000/openapi.json', false],
    ['refuses a git input on a private address', 'git+https://10.0.0.5/api.git#main:openapi.yaml', false],
    ['saves a URL input on a public address', 'https://93.184.216.34/openapi.yaml', true],
  ])('%s', async (_label, input, applied) => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({ root: project, permissions: { allowConfigEdit: true, allowInputEdit: true } })

    const result = await runner.saveConfig({ edits: [{ operation: ConfigEditOperation.SET_INPUT, input }] })
    expect(result.outcomes[0]).toMatchObject({ applied })
    expect((await read(join(project, 'kubb.config.ts'))).includes(input)).toBe(applied)
  })

  it('refuses a file input behind a symlink in the project that points outside it', async () => {
    const project = await projectWithConfig()
    const outside = await mkdtemp(join(tmpdir(), 'kubb-studio-outside-'))
    await symlink(outside, join(project, 'linked'), 'dir')
    const { runner } = await connectStudio({ root: project, permissions: { allowConfigEdit: true, allowInputEdit: true } })

    try {
      const result = await runner.saveConfig({ edits: [{ operation: ConfigEditOperation.SET_INPUT, input: './linked/openapi.yaml' }] })

      expect(result.outcomes[0]).toMatchObject({ applied: false, reason: RunnerMessage.INPUT_OUTSIDE_PROJECT })
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('keeps a pasted JSON spec in openapi.json', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })

    await runner.saveConfig({ edits: [{ operation: ConfigEditOperation.SET_INPUT, input: '{"openapi":"3.1.0"}' }] })

    expect(await read(join(project, 'openapi.json'))).toBe('{"openapi":"3.1.0"}')
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './openapi.json',`)
  })

  it('leaves the saved spec alone when the config edit is refused', async () => {
    const project = await mkdtemp(join(tmpdir(), 'kubb-save-input-'))
    cleanups.push(() => rm(project, { recursive: true, force: true }))
    await writeFile(join(project, 'kubb.config.ts'), `export default defineConfig({ input: './openapi.yaml', ...overrides, plugins: [] })\n`)
    await writeFile(join(project, 'openapi.yaml'), 'openapi: 3.0.0\n')
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })

    await expect(runner.saveConfig({ edits: [{ operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }] })).resolves.toMatchObject({
      outcomes: [{ applied: false }],
      changed: false,
    })
    expect(await read(join(project, 'openapi.yaml'))).toBe('openapi: 3.0.0\n')
  })

  // `partial` empties the file first, as a write that fails partway does.
  function failWriteTo(fileName: string, error: Error, { partial = false } = {}) {
    const actualWrite = vi.mocked(writeFileCallback).getMockImplementation()! as (...args: Array<unknown>) => void
    vi.mocked(writeFileCallback).mockImplementation(((file: unknown, ...rest: Array<unknown>) => {
      if (!String(file).endsWith(fileName)) return actualWrite(file, ...rest)
      if (partial) writeFileSync(String(file), '')
      ;(rest.at(-1) as (error: Error) => void)(error)
    }) as typeof writeFileCallback)
    cleanups.push(async () => {
      vi.mocked(writeFileCallback).mockImplementation(actualWrite as typeof writeFileCallback)
    })
  }

  it('leaves the spec as it was and the config unchanged when the spec write fails', async () => {
    const project = await projectWithConfig()
    await writeFile(join(project, 'openapi.yaml'), 'openapi: 3.0.0\n')
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    failWriteTo('openapi.yaml', new Error('ENOSPC'), { partial: true })
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({ outcomes: [{ edit, applied: false, reason: 'ENOSPC' }], changed: false })
    expect(await read(join(project, 'openapi.yaml'))).toBe('openapi: 3.0.0\n')
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './sample.yaml',`)
  })

  it('puts the replaced spec back when the config write fails', async () => {
    const project = await projectWithConfig()
    await writeFile(join(project, 'openapi.yaml'), 'openapi: 3.0.0\n')
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    failWriteTo('kubb.config.ts', new Error('EACCES'))
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({ outcomes: [{ edit, applied: false, reason: 'EACCES' }], changed: false })
    expect(await read(join(project, 'openapi.yaml'))).toBe('openapi: 3.0.0\n')
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './sample.yaml',`)
  })

  it('reports the spec it could not put back when both the config write and the rollback fail', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    failWriteTo('kubb.config.ts', new Error('EACCES'))
    const actualRm = vi.mocked(rm).getMockImplementation()!
    cleanups.push(async () => void vi.mocked(rm).mockImplementation(actualRm))
    vi.mocked(rm).mockImplementation(async (file, options) =>
      String(file).endsWith('openapi.yaml') ? Promise.reject(new Error('EBUSY')) : actualRm(file, options),
    )
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({
      outcomes: [{ edit, applied: false, reason: 'EACCES. Could not put back openapi.yaml' }],
      changed: true,
    })
  })

  it('reports a failed spec write on its own edit and keeps the config off the missing file', async () => {
    const project = await mkdtemp(join(tmpdir(), 'kubb-save-input-'))
    cleanups.push(() => rm(project, { recursive: true, force: true }))
    await writeFile(join(project, 'kubb.config.ts'), `export default defineConfig([{ input: './a.yaml', plugins: [] }, { input: './b.yaml', plugins: [] }])\n`)
    // A directory in the way makes the second spec's write fail.
    await mkdir(join(project, 'openapi-1.yaml'))
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    const edits: Array<ConfigEdit> = [
      { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' },
      { operation: ConfigEditOperation.SET_INPUT, config: 1, input: 'openapi: 3.0.0\n' },
    ]

    await expect(runner.saveConfig({ edits })).resolves.toStrictEqual({
      outcomes: [
        { edit: edits[0], applied: true },
        { edit: edits[1], applied: false, reason: expect.stringContaining('EISDIR') },
      ],
      changed: true,
    })
    const config = await read(join(project, 'kubb.config.ts'))
    expect([config.includes(`input: './openapi.yaml'`), config.includes(`input: './b.yaml'`)]).toStrictEqual([true, true])
  })

  it('strips escape sequences from the name of the Studio user and caps its length', async () => {
    const { hooks, heard } = withHooks()
    const command = heard('studio:command')
    const project = await projectWithConfig()
    const { runner } = await connectStudio({ hooks, root: project, permissions: { allowConfigEdit: true } })

    await runner.saveConfig({ edits: [], requestedBy: `\u001b[2J\u001b]0;pwned\u0007Eve\r${'x'.repeat(100)}` })

    expect(command).toHaveBeenCalledWith(expect.objectContaining({ command: 'saveConfig', requestedBy: `Eve${'x'.repeat(61)}` }))
  })

  it('refuses a blank spec without writing a file', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({
      root: project,
      permissions: { allowConfigEdit: true, allowInputEdit: true },
      connectInfo: { ...info, managed: true },
    })
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: '  ' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({
      outcomes: [{ edit, applied: false, reason: 'the edit names no input' }],
      changed: false,
    })
    await expect(read(join(project, 'openapi.yaml'))).rejects.toThrow()
  })

  it('refuses to keep a spec without allowInputEdit', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({ root: project, permissions: { allowConfigEdit: true }, connectInfo: { ...info, managed: true } })
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'https://example.com/openapi.yaml' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({
      outcomes: [{ edit, applied: false, reason: RunnerMessage.INPUT_EDIT_NOT_ALLOWED }],
      changed: false,
    })
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './sample.yaml',`)
  })

  it('keeps a spec with allowInputEdit alone, and refuses a plugin edit in the same save', async () => {
    const project = await projectWithConfig()
    const { runner } = await connectStudio({ root: project, permissions: { allowInputEdit: true }, connectInfo: { ...info, managed: true } })
    const setInput: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }
    const disable: ConfigEdit = { operation: ConfigEditOperation.DISABLE_PLUGIN, config: 0, plugin: '@kubb/plugin-ts' }

    await expect(runner.saveConfig({ edits: [setInput, disable] })).resolves.toStrictEqual({
      outcomes: [
        { edit: setInput, applied: true },
        { edit: disable, applied: false, reason: RunnerMessage.CONFIG_EDIT_NOT_ALLOWED },
      ],
      changed: true,
    })
    expect(await read(join(project, 'kubb.config.ts'))).toContain(`input: './openapi.yaml',`)
  })

  it('names allowInputEdit when a save of only a spec holds no permission', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const { runner } = await connectStudio({ hooks })
    const edit: ConfigEdit = { operation: ConfigEditOperation.SET_INPUT, input: 'openapi: 3.1.0\n' }

    await expect(runner.saveConfig({ edits: [edit] })).resolves.toStrictEqual({
      outcomes: [{ edit, applied: false, reason: RunnerMessage.INPUT_EDIT_NOT_ALLOWED }],
      changed: false,
    })
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ permission: RunnerPermission.INPUT_EDIT }))
  })
})

describe('checkout cleanup', () => {
  it('frees the generation slot when removing the git checkout fails', async () => {
    vi.mocked(checkoutGitInput).mockResolvedValueOnce({
      path: '/checkout/openapi.yaml',
      dir: '/checkout',
      dispose: async () => {
        throw new Error('EBUSY')
      },
    })
    const { runner } = await connectStudio({ connectInfo: { ...info, managed: true } })

    await expect(
      runner.startGeneration({ run: { id: 'first' }, config: { input: 'git+https://example.com/api.git#main:openapi.yaml' } }).result(),
    ).rejects.toThrow('EBUSY')

    await expect(run({ runner, runId: 'second' })).resolves.toMatchObject({ status: 'success' })
  })
})

describe('disconnect during generation', () => {
  it('waits for the canceled run before opening the next socket', async () => {
    const loaded = Promise.withResolvers<Array<Config>>()
    const loadConfigs = vi
      .fn()
      .mockResolvedValueOnce([projectConfig()])
      .mockImplementationOnce(() => loaded.promise)
      .mockResolvedValue([projectConfig()])
    const { runner, socket, sockets } = await connectStudio({ loadConfigs })
    const generation = run({ runner, runId: 'interrupted' }).catch(() => {})
    await vi.waitFor(() => expect(loadConfigs).toHaveBeenCalledTimes(2))
    await expect(run({ runner, runId: 'duplicate' })).rejects.toThrow('already in progress')

    socket.close(1006)
    await Promise.resolve()
    expect(sockets).toHaveLength(1)
    loaded.resolve([projectConfig()])
    await generation

    await vi.waitFor(() => expect(sockets).toHaveLength(2))
    await expect(run({ runner, runId: 'late' })).rejects.toThrow('Connection is closed')
  })

  it('cancels the run before a slow listener has heard why, and tells the host why it stopped', async () => {
    const hooks = new Hookable<KubbHooks>()
    const heard = Promise.withResolvers<void>()
    const warn = vi.fn(() => heard.promise)
    hooks.hook('studio:warn', warn)
    const loaded = Promise.withResolvers<Array<Config>>()
    const loadConfigs = vi
      .fn()
      .mockResolvedValueOnce([projectConfig()])
      .mockImplementationOnce(() => loaded.promise)
      .mockResolvedValue([projectConfig()])
    const { runner, socket } = await connectStudio({ hooks, loadConfigs })
    const generation = run({ runner, runId: 'interrupted' })
    await vi.waitFor(() => expect(loadConfigs).toHaveBeenCalledTimes(2))

    socket.close(1011)
    loaded.resolve([projectConfig()])

    await expect(generation).rejects.toThrow('Generation canceled')
    expect(warn).toHaveBeenCalledWith({ message: 'Canceled the running generation: the connection to Kubb Studio closed' })
    heard.resolve()
  })
})

describe('serveRunner', () => {
  function servePeer(overrides: Partial<Parameters<typeof serveRunner>[0]> = {}) {
    const toRunner = new PassThrough()
    const toPeer = new PassThrough()
    const shutdown = new AbortController()
    const done = serveRunner({
      transport: lineTransport({ input: toRunner, output: toPeer }),
      configPath: 'kubb.config.ts',
      version: '2.0.0',
      root,
      loadConfigs: async () => [projectConfig()],
      runnerType: 'managed',
      permissions: { allowRead: true },
      signal: shutdown.signal,
      ...overrides,
    })
    const runner: RpcStub<RunnerApi> = new RpcSession<RunnerApi>(lineTransport({ input: toPeer, output: toRunner })).getRemoteMain()
    cleanups.push(async () => {
      shutdown.abort()
      await done
    })

    return { runner, done, shutdown, toRunner }
  }

  it('answers the handshake, generates from the spec the peer sends and hands back the files', async () => {
    const { runner } = servePeer()

    await expect(runner.connect(info)).resolves.toMatchObject({
      versions: { runner: '2.0.0' },
      config: { path: 'kubb.config.ts' },
      permissions: { allowRead: true, allowWrite: false },
    })
    const run = runner.startGeneration({ run: { id: 'run-1' }, config: { input: 'openapi: 3.1.0' } })
    await expect(run.result()).resolves.toMatchObject({ status: 'success', files: ['src/gen/pet.ts'] })
    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: ['src/gen/pet.ts'] })).resolves.toMatchObject({
      files: { 'src/gen/pet.ts': expect.stringContaining('export const pet = 1') },
    })
  })

  it('refuses a command before the handshake', async () => {
    const { runner } = servePeer()

    await expect(runner.readFiles({ run: { id: 'run-1' }, paths: [] })).rejects.toThrow('Studio must call connect() before any other command')
  })

  it('resolves once the peer closes its end, and cancels the generation it left running', async () => {
    const { hooks, heard } = withHooks()
    const warn = heard('studio:warn')
    const gate = Promise.withResolvers<void>()
    let calls = 0
    const loadConfigs = async () => {
      if (++calls === 2) await gate.promise
      return [projectConfig()]
    }
    const { runner, done, toRunner } = servePeer({ hooks, loadConfigs })
    await runner.connect(info)
    const result = runner.startGeneration({ run: { id: 'run-1' }, config: {} }).result()
    void result.catch(() => {})
    await vi.waitFor(() => expect(calls).toBe(2))

    toRunner.end()
    gate.resolve()

    await expect(done).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith({ message: 'Canceled the running generation: the connection to Kubb Studio closed' })
  })

  it('resolves when the host aborts, and fails the command the peer waits for', async () => {
    const { runner, done, shutdown } = servePeer({ loadConfigs: () => new Promise(() => {}) })
    const pending = runner.connect(info)

    shutdown.abort()

    await expect(done).resolves.toBeUndefined()
    await expect(pending).rejects.toThrow('The peer closed the stream')
  })
})

describe('lineTransport', () => {
  it('rejects a send that waits on a full output once that output closes', async () => {
    const output = new PassThrough({ highWaterMark: 1 })
    const sent = lineTransport({ input: new PassThrough(), output }).send('{}')

    output.destroy()

    await expect(sent).rejects.toThrow('aborted')
  })

  it('rejects a send that waits on a socket whose writable side ended', async () => {
    const output = new Duplex({ writableHighWaterMark: 1, read() {}, write: (_chunk, _encoding, done) => setImmediate(done) })
    const sent = lineTransport({ input: new PassThrough(), output }).send('{}')

    output.end()

    await expect(sent).rejects.toThrow('aborted')
  })

  it('ends the session instead of the process when the output fails', async () => {
    const output = new PassThrough()
    const transport = lineTransport({ input: new PassThrough(), output })

    output.destroy(new Error('EPIPE'))

    await expect(transport.receive()).rejects.toThrow('The peer closed the stream')
  })
})
