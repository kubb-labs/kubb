import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRun } from '@kubb/core'
import type * as studioModule from '@kubb/studio'
import type { ConnectRunnerOptions, RunnerConnection, RunnerEvent } from '@kubb/studio'
import type * as loggerModule from './utils/logger.ts'
import type { Credentials } from './utils/storage.ts'

const pairRunner = vi.fn()
const renewRunnerToken = vi.fn()
const connectRunner = vi.fn()
const { x } = vi.hoisted(() => ({ x: vi.fn() }))
const logger = { info: vi.fn(), success: vi.fn(), warn: vi.fn(), error: vi.fn() }
const loadConfigs = vi.fn()
const store = vi.hoisted(() => ({ credentials: undefined as Credentials | undefined }))

class InvalidRunnerTokenError extends Error {}
class PairingCanceledError extends Error {}

vi.mock('tinyexec', () => ({ x }))
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number, _value: unknown, { signal }: { signal: AbortSignal }) =>
    new Promise((resolve, reject) => {
      const timer = globalThis.setTimeout(resolve, ms)
      signal.addEventListener(
        'abort',
        () => {
          globalThis.clearTimeout(timer)
          reject(new Error('aborted'))
        },
        { once: true },
      )
    }),
}))

vi.mock('@kubb/studio', async (importOriginal) => ({
  ...(await importOriginal<typeof studioModule>()),
  connectRunner,
  pairRunner,
  renewRunnerToken,
  generateRunnerKey: () => 'runner-key',
  InvalidRunnerTokenError,
  PairingCanceledError,
  defaultStudioUrl: 'https://kubb.studio',
}))
vi.mock('./utils/configLoader.ts', () => ({ createConfigLoader: () => ({ load: loadConfigs }) }))
vi.mock('./utils/logger.ts', async (importOriginal) => ({ ...(await importOriginal<typeof loggerModule>()), logger }))
vi.mock('./utils/storage.ts', () => ({
  createCredentialStore: () => ({
    read: async (studioUrl: string) => (store.credentials?.studioUrl === studioUrl ? store.credentials : null),
    write: async (credentials: typeof store.credentials) => void (store.credentials = credentials),
    clear: async () => void (store.credentials = undefined),
    getMachineId: async () => 'machine-id',
  }),
}))

const STUDIO_URL = 'https://studio.test'
const connected: RunnerEvent = {
  type: 'studio:connected',
  data: {
    url: STUDIO_URL,
    runner: { slug: 'brave-otter' },
    studioVersion: '1.2.3',
    versions: { studio: '1.2.3', runner: '2.0.0', kubb: '5.6.0' },
  },
  timestamp: 0,
}

/**
 * What `connectRunner` returns for a connection that sends the events `serve` yields, if any. `closed` settles the way
 * `serve` ends, so one that throws is a refused connection.
 */
function connection(serve: () => AsyncGenerator<RunnerEvent, void> | Promise<void>): RunnerConnection {
  const closed = Promise.withResolvers<void>()
  closed.promise.catch(() => {})
  async function* events() {
    try {
      const served = serve()
      if (!(served instanceof Promise)) yield* served
      await served
      closed.resolve()
    } catch (error) {
      closed.reject(error)
    }
  }

  return { events: events(), closed: closed.promise }
}

/**
 * Queues what each `connectRunner` call does: `rejected` throws the runtime's error for a refused token,
 * and `connected then rejected` announces the session first. A call past the queue returns like a shutdown.
 */
function mockConnection(...attempts: Array<'rejected' | 'connected then rejected'>): Array<ConnectRunnerOptions> {
  const calls: Array<ConnectRunnerOptions> = []
  connectRunner.mockImplementation((options: ConnectRunnerOptions) =>
    connection(async function* () {
      calls.push(options)
      const attempt = attempts[calls.length - 1]
      if (!attempt) return
      if (attempt === 'connected then rejected') yield connected
      throw new InvalidRunnerTokenError('Runner token was revoked.')
    }),
  )
  return calls
}

async function runHost(): Promise<{ close: () => void; run: Promise<void> }> {
  const { createRunner } = await import('./studio.ts')
  const shutdown = new AbortController()
  const run = createRunner({ signal: shutdown.signal }).run()
  await run.catch(() => {})
  return { close: () => shutdown.abort(), run }
}

type ReplicaRun = { exit: (code?: number) => void; signal: AbortSignal }

let replicaRuns: Array<ReplicaRun> = []

function mockReplicaRuns() {
  replicaRuns = []
  x.mockImplementation(
    (_command, _args, { signal }: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        const fail = (error: Error) => reject(error)
        signal.addEventListener('abort', () => fail(new Error('aborted')), { once: true })
        replicaRuns.push({
          signal,
          exit: (code = 1) => (code === 0 ? resolve({ exitCode: 0 }) : reject(Object.assign(new Error(`exit ${code}`), { exitCode: code }))),
        })
      }),
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
  store.credentials = undefined
  pairRunner.mockResolvedValue({ token: 'paired-token', runner: { id: 'runner-1', slug: 'brave-otter', name: 'kubb-runner' } })
  mockConnection()
  mockReplicaRuns()
  vi.stubEnv('KUBB_STUDIO_URL', STUDIO_URL)
  vi.stubEnv('KUBB_RUNNER_SECRET', 'e2e-secret')
  // A Studio without the refresh route, so the host keeps the token it has.
  renewRunnerToken.mockResolvedValue(null)
})

describe('studio host', () => {
  it('pairs as a user agent when it holds no credentials, stores them, and connects', async () => {
    const calls = mockConnection()

    await runHost()

    expect(pairRunner).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'user', studioUrl: STUDIO_URL, machineId: 'machine-id', privateKey: 'runner-key', maxAttempts: 5 }),
    )
    expect(store.credentials).toStrictEqual({
      studioUrl: STUDIO_URL,
      token: 'paired-token',
      runnerSlug: 'brave-otter',
      issuedAt: expect.any(String),
      privateKey: 'runner-key',
    })
    expect(calls[0]).toMatchObject({ token: 'paired-token', privateKey: 'runner-key', studioUrl: STUDIO_URL })
  })

  it('connects with a pre-issued KUBB_RUNNER_TOKEN instead of pairing, and stores it', async () => {
    vi.stubEnv('KUBB_RUNNER_TOKEN', 'issued-token')
    vi.stubEnv('KUBB_RUNNER_SLUG', 'acme-managed')
    const calls = mockConnection()

    await runHost()

    expect(pairRunner).not.toHaveBeenCalled()
    expect(calls[0]).toMatchObject({ token: 'issued-token', studioUrl: STUDIO_URL })
    expect(store.credentials).toStrictEqual({ studioUrl: STUDIO_URL, token: 'issued-token', runnerSlug: 'acme-managed' })
  })

  it('exits instead of pairing when Studio rejects a pre-issued token', async () => {
    vi.stubEnv('KUBB_RUNNER_TOKEN', 'issued-token')
    mockConnection('rejected')

    const { run } = await runHost()

    await expect(run).rejects.toBeInstanceOf(InvalidRunnerTokenError)
    expect(pairRunner).not.toHaveBeenCalled()
    expect(store.credentials).toBeUndefined()
  })

  it('forgets a rejected token and pairs again', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'revoked-token' }
    const calls = mockConnection('rejected')

    await runHost()

    expect(pairRunner).toHaveBeenCalledTimes(1)
    expect(calls.map(({ token }) => token)).toStrictEqual(['revoked-token', 'paired-token'])
    expect(store.credentials).toMatchObject({ token: 'paired-token' })
  })

  it('leaves a rejected shared token for the primary process to replace', async () => {
    vi.stubEnv('KUBB_RUNNER_REPLICA_INDEX', '1')
    store.credentials = { studioUrl: STUDIO_URL, token: 'revoked-token' }
    mockConnection('rejected')
    const credentials = { ...store.credentials }
    const { run } = await runHost()

    await expect(run).rejects.toBeInstanceOf(InvalidRunnerTokenError)
    expect(store.credentials).toStrictEqual(credentials)
    expect(pairRunner).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('runner:reauth', 'Replica token rejected; will retry stored credentials', {
      runnerSlug: undefined,
      message: 'Runner token was revoked.',
    })
  })

  it('refreshes a token issued over a day ago, proving the machine, and connects with the new one', async () => {
    store.credentials = {
      studioUrl: STUDIO_URL,
      token: 'old-token',
      privateKey: 'runner-key',
      issuedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    }
    renewRunnerToken.mockResolvedValue({ token: 'new-token' })
    const calls = mockConnection()

    await runHost()

    expect(renewRunnerToken).toHaveBeenCalledWith(
      expect.objectContaining({ studioUrl: STUDIO_URL, token: 'old-token', machineId: 'machine-id', privateKey: 'runner-key' }),
    )
    expect(calls[0]).toMatchObject({ token: 'new-token' })
    expect(Date.now() - Date.parse(store.credentials!.issuedAt!)).toBeLessThan(5_000)
    expect(store.credentials).toMatchObject({ token: 'new-token' })
  })

  it('leaves a token issued today alone, and never refreshes a pre-issued one', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'fresh-token', issuedAt: new Date().toISOString() }
    await runHost()
    vi.stubEnv('KUBB_RUNNER_TOKEN', 'issued-token')
    store.credentials = undefined
    await runHost()

    expect(renewRunnerToken).not.toHaveBeenCalled()
  })

  it('reconnects with the stored token when another process refreshed the one it was rejected for', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'old-token', issuedAt: new Date().toISOString() }
    const calls: Array<ConnectRunnerOptions> = []
    connectRunner.mockImplementation((options: ConnectRunnerOptions) =>
      connection(async () => {
        calls.push(options)
        if (calls.length > 1) return
        store.credentials = { studioUrl: STUDIO_URL, token: 'refreshed-token', issuedAt: new Date().toISOString() }
        throw new InvalidRunnerTokenError('Runner token was revoked.')
      }),
    )

    await runHost()

    expect(pairRunner).not.toHaveBeenCalled()
    expect(calls.map(({ token }) => token)).toStrictEqual(['old-token', 'refreshed-token'])
  })

  it('trades a rejected token in before asking for a new approval, for a refresh whose answer was lost', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'replaced-token', issuedAt: new Date().toISOString() }
    renewRunnerToken.mockResolvedValue({ token: 'recovered-token' })
    const calls = mockConnection('rejected')

    await runHost()

    expect(pairRunner).not.toHaveBeenCalled()
    expect(calls.map(({ token }) => token)).toStrictEqual(['replaced-token', 'recovered-token'])
  })

  it('fails instead of looping when a freshly paired token is rejected before it connects', async () => {
    mockConnection('rejected')

    const { run } = await runHost()

    await expect(run).rejects.toBeInstanceOf(InvalidRunnerTokenError)
    expect(pairRunner).toHaveBeenCalledTimes(1)
  })

  it('pairs again for a rejection that arrives after the fresh token connected', async () => {
    mockConnection('connected then rejected')

    await runHost()

    expect(pairRunner).toHaveBeenCalledTimes(2)
  })

  it('logs the connection lifecycle, and names the env var for a missing permission', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'stored-token', runnerSlug: 'brave-otter' }
    connectRunner.mockImplementation(() =>
      connection(async function* () {
        yield connected
        const message = 'Ignored save: editing kubb.config.ts was not granted'
        yield { type: 'studio:message', data: { level: 'warn', message, permission: 'allowConfigEdit' }, timestamp: 0 }
      }),
    )

    await runHost()

    expect(logger.success).toHaveBeenCalledWith('runner:connect', 'Connected to Kubb Studio', {
      runnerSlug: 'brave-otter',
      studioVersion: '1.2.3',
      runnerVersion: '2.0.0',
      kubbVersion: '5.6.0',
    })
    expect(logger.warn).toHaveBeenCalledWith('runner:connect', 'Kubb Studio warning', {
      runnerSlug: 'brave-otter',
      message: 'Ignored save: editing kubb.config.ts was not granted; set KUBB_RUNNER_ALLOW_CONFIG_EDIT=true to allow it',
    })
  })

  it('logs a finished request and an error of a run without the query of a URL', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'stored-token' }
    const url = 'https://kubb.dev/api.yaml?token=secret'
    connectRunner.mockImplementation(() =>
      connection(async function* () {
        yield { type: 'studio:request:done', data: { request: 'readInput', info: `read ${url}`, success: true }, timestamp: 0 }
        const run = createRun()
        run.emit(
          { type: 'kubb:message', data: { level: 'error', message: 'Cannot read the spec' } },
          new Error('Cannot read the spec', { cause: new Error(`GET ${url}`) }),
        )
        run.close()
        yield* run.events
      }),
    )

    await runHost()

    const runnerSlug = undefined
    expect(logger.info).toHaveBeenCalledWith('runner:rpc', 'Studio request finished', {
      runnerSlug,
      request: 'readInput',
      info: 'read https://kubb.dev/api.yaml',
    })
    expect(logger.error).toHaveBeenCalledWith('runner:rpc', 'Kubb error', { runnerSlug, message: 'Cannot read the spec: GET https://kubb.dev/api.yaml' })
  })

  it('logs why the config failed loading, since Studio only shows a 503', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'stored-token' }
    loadConfigs.mockRejectedValueOnce(new Error("Config failed loading: Cannot find module '@kubb/plugin-axios'"))
    connectRunner.mockImplementation((options: ConnectRunnerOptions) =>
      connection(async () => {
        await expect(options.loadConfigs()).rejects.toThrow('Config failed loading')
      }),
    )

    await runHost()

    expect(logger.error).toHaveBeenCalledWith('runner:config', "Config failed loading: Cannot find module '@kubb/plugin-axios'", {
      configPath: expect.any(String),
    })
  })

  it('logs why Studio rejected the token in full, with only the token masked', async () => {
    const token = 'stored-token-0123456789'
    store.credentials = { studioUrl: STUDIO_URL, token }
    connectRunner.mockImplementationOnce(() =>
      connection(async () => {
        throw new InvalidRunnerTokenError(`Studio refused ${token}: the operation was aborted due to timeout`)
      }),
    )

    await runHost()

    expect(logger.warn).toHaveBeenCalledWith('runner:reauth', 'Studio rejected the token, requesting a new pairing code', {
      runnerSlug: undefined,
      message: 'Studio refused stored-t…6789: the operation was aborted due to timeout',
    })
  })

  it('logs why a token refresh failed in full', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'old-token', issuedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() }
    renewRunnerToken.mockRejectedValue(new Error('The operation was aborted due to timeout'))

    await runHost()

    expect(logger.warn).toHaveBeenCalledWith('runner:reauth', 'Could not refresh the runner token', {
      runnerSlug: undefined,
      message: 'The operation was aborted due to timeout',
    })
  })

  it('passes its shutdown signal to the connection, and treats a canceled pairing as a shutdown', async () => {
    store.credentials = { studioUrl: STUDIO_URL, token: 'stored-token' }
    const calls = mockConnection()
    const { close } = await runHost()

    close()
    expect(calls[0]?.signal?.aborted).toBe(true)

    store.credentials = undefined
    pairRunner.mockRejectedValueOnce(new PairingCanceledError())
    await expect((await runHost()).run).resolves.toBeUndefined()
  })
})

describe('replica processes (KUBB_RUNNER_MAX_CONCURRENT)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts siblings with separate ports and one slot each, then stops them on shutdown', async () => {
    vi.stubEnv('KUBB_RUNNER_MAX_CONCURRENT', '3')
    vi.stubEnv('PORT', '4000')

    const { close } = await runHost()

    expect(x).toHaveBeenCalledTimes(2)
    expect(x.mock.calls[0]![0]).toBe(process.execPath)
    expect(x.mock.calls[0]![1]).toEqual([process.argv[1]])
    expect(x.mock.calls[0]![2].nodeOptions.env).toMatchObject({ PORT: '4001', KUBB_RUNNER_MAX_CONCURRENT: '1', KUBB_RUNNER_REPLICA_INDEX: '1' })
    expect(x.mock.calls[1]![2].nodeOptions.env).toMatchObject({ PORT: '4002', KUBB_RUNNER_MAX_CONCURRENT: '1', KUBB_RUNNER_REPLICA_INDEX: '2' })

    close()
    expect(replicaRuns).toHaveLength(2)
    expect(replicaRuns.every(({ signal }) => signal.aborted)).toBe(true)
  })

  it('restarts a sibling that exits unexpectedly, but not once shutdown has started', async () => {
    vi.useFakeTimers()
    vi.stubEnv('KUBB_RUNNER_MAX_CONCURRENT', '2')
    const { close } = await runHost()

    expect(x).toHaveBeenCalledTimes(1)
    replicaRuns[0]?.exit()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(x).toHaveBeenCalledTimes(2)

    close()
    await vi.runAllTimersAsync()
    expect(x).toHaveBeenCalledTimes(2)
  })

  it('backs off repeated crashes and cancels a pending restart on shutdown', async () => {
    vi.useFakeTimers()
    vi.stubEnv('KUBB_RUNNER_MAX_CONCURRENT', '2')
    const { close } = await runHost()

    replicaRuns[0]?.exit()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(x).toHaveBeenCalledTimes(2)

    replicaRuns[1]?.exit()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1_999)
    expect(x).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(x).toHaveBeenCalledTimes(3)
    close()
    await vi.runAllTimersAsync()
    expect(x).toHaveBeenCalledTimes(3)
  })
})
