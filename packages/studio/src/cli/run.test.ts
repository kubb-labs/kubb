import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import * as prompts from '@clack/prompts'
import * as shared from '@internals/shared'
import * as terminal from '@internals/shared/cli'
import * as utils from '@internals/utils'
import { type Config, Diagnostics } from '@kubb/core'
import type { BuildModule } from '../buildRun.ts'
import { type ConnectRunnerOptions, connectRunner, InvalidRunnerTokenError } from '../connect.ts'
import { PairingCanceledError, PairingCodeError, pairRunner, redeemPairingCode, renewRunnerToken } from '../pair.ts'
import type { RunnerConnection, RunnerEvent } from '../runnerEvents.ts'
import * as credentialsStore from './credentials.ts'
import type { Credentials } from './credentials.ts'
import * as background from './background.ts'
import { loadBuild } from './loadBuild.ts'
import { resolvePermissions } from './permissions.ts'
import { connect, login, PAIRING_CODE_ENV, prepareConnection, runStudio, type StudioOptions } from './run.ts'

vi.mock('@clack/prompts', () => ({
  multiselect: vi.fn(),
  isCancel: vi.fn(),
  spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
  log: { message: vi.fn() },
  intro: vi.fn(),
  outro: vi.fn(),
  updateSettings: vi.fn(),
  settings: { aliases: new Map([['\u0003', 'cancel']]) },
}))
vi.mock('./loadBuild.ts', () => ({ loadBuild: vi.fn() }))
vi.mock('../connect.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connect.ts')>()),
  connectRunner: vi.fn(),
}))
vi.mock('../pair.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pair.ts')>()),
  pairRunner: vi.fn(),
  redeemPairingCode: vi.fn(),
  renewRunnerToken: vi.fn(),
}))

const multiselect = vi.mocked(prompts.multiselect)

const options: StudioOptions = {
  version: '0.0.0',
  studioUrl: 'http://localhost:3000',
  permission: {
    allowRead: false,
    allowReadInput: false,
    allowWrite: false,
    allowConfigEdit: false,
    allowAdd: false,
    allowUpdate: false,
    allowRemove: false,
    allowInputEdit: false,
    allowExec: false,
  },
  autoOpen: false,
}

const credentials: Credentials = { studioUrl: options.studioUrl, token: 'token', issuedAt: new Date().toISOString(), runnerId: 'id', runnerSlug: 'slug' }

type ProjectOptions = {
  /**
   * The credential this machine has stored for the project, or `null` when it has not paired yet.
   */
  stored?: Credentials | null
  ci?: boolean
  tty?: boolean
}

/**
 * Stands in for the machine a test runs on: what is paired, whether a browser is reachable, and
 * the project config, so no test touches `~/.kubb` or a real `kubb.config.ts`.
 */
function stubProject({ stored = null, ci = false, tty = true }: ProjectOptions = {}) {
  const read = vi.spyOn(credentialsStore, 'readCredentials').mockResolvedValue(stored)
  const write = vi.spyOn(credentialsStore, 'writeCredentials').mockResolvedValue(undefined)
  const clear = vi.spyOn(credentialsStore, 'clearCredentials').mockResolvedValue(undefined)
  const update = vi.spyOn(credentialsStore, 'updateCredentials').mockImplementation(async (change) => {
    const next = change(await credentialsStore.readCredentials())
    if (next) await credentialsStore.writeCredentials(next)
    return next
  })
  const machineId = vi.spyOn(credentialsStore, 'getMachineId').mockResolvedValue('machine-secret')
  const configs = vi.spyOn(shared, 'loadConfigs').mockResolvedValue({
    configPath: '/project/kubb.config.ts',
    configs: [{ name: 'test', input: 'spec.yaml', output: { path: './gen' }, plugins: [] } as unknown as Config],
  })
  const isCI = vi.spyOn(utils, 'isCIEnvironment').mockReturnValue(ci)
  const canUseTTY = vi.spyOn(terminal, 'canUseTTY').mockReturnValue(tty)
  const copy = vi.spyOn(utils, 'copyToClipboard').mockResolvedValue(true)
  multiselect.mockResolvedValue([])
  // A Studio without the refresh route, unless a test says otherwise.
  vi.mocked(renewRunnerToken).mockResolvedValue(null)

  return {
    write,
    clear,
    copy,
    [Symbol.dispose]() {
      for (const spy of [read, write, clear, update, machineId, configs, isCI, canUseTTY, copy]) {
        spy.mockRestore()
      }
    },
  }
}

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-home-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  await rm(home, { recursive: true, force: true })
})

/**
 * Mocks a browser pairing the user approves. `runnerId` is what decides whether the reauthenticated
 * runner keeps the stored credential's identity, and so its saved project permissions.
 */
function mockPairing(runnerId: string = credentials.runnerId, organizationSlug?: string) {
  vi.mocked(pairRunner).mockImplementation(async ({ onCode }) => {
    await onCode(
      {
        device_code: 'device',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://studio/pair',
        verification_uri_complete: 'https://studio/pair?user_code=ABCD-EFGH',
        expires_in: 60,
        interval: 1,
      },
      1,
    )

    return { token: 'new-token', runner: { id: runnerId, slug: 'slug', name: 'demo' }, ...(organizationSlug && { organization: { slug: organizationSlug } }) }
  })
}

describe('runStudio', () => {
  it.each([
    ['the paired Studio without --url', undefined, 'http://localhost:4002'],
    ['--url over the paired Studio', 'https://studio.example.com', 'https://studio.example.com'],
  ])('uses %s', async (_case, url, expected) => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    using _paired = vi.spyOn(credentialsStore, 'readPairedStudioUrl').mockResolvedValue('http://localhost:4002')
    const action = vi.fn(async () => {})

    await runStudio({ url, logLevel: 'silent' }, action)

    expect(action).toHaveBeenCalledWith(expect.objectContaining({ studioUrl: expected }))
  })

  it('uses the hosted Studio when the project is not paired', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    const action = vi.fn(async () => {})

    await runStudio({ logLevel: 'silent' }, action)

    expect(action).toHaveBeenCalledWith(expect.objectContaining({ studioUrl: 'https://kubb.studio' }))
  })

  it('prints the help of a failure and sets the exit code', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Diagnostics.Error({ code: Diagnostics.code.unknown, severity: 'error', message: 'Studio is down.', help: 'Try again later.' })

    await runStudio({ logLevel: 'silent' }, async () => Promise.reject(failure), { json: true })

    expect(printed.mock.calls.join('\n')).toContain('fix: Try again later.')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })

  it('sends the failure as a diagnostic with the telemetry event', async () => {
    const report = vi.fn(async () => {})
    using _track = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Diagnostics.Error({ code: 'KUBB_STUDIO_NOT_PAIRED', severity: 'error', message: 'Pair first.' })

    await runStudio({ logLevel: 'silent' }, async () => Promise.reject(failure), { json: true })

    process.exitCode = undefined
    expect(report).toHaveBeenCalledWith({ status: 'failed', diagnostics: [failure.diagnostic] })
  })

  it('exits with code 2 for an invalid argument', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message: 'An organization CI API key is required.' })

    await runStudio({ logLevel: 'silent' }, async () => Promise.reject(failure), { json: true })

    expect(process.exitCode).toBe(2)
    process.exitCode = undefined
  })
})

describe('login', () => {
  it('pairs this machine as a cli runner and stores the approved token', async () => {
    using project = stubProject()
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()

    await expect(login(options)).resolves.toMatchObject({ token: 'new-token', runnerId: credentials.runnerId })
    expect(pairRunner).toHaveBeenCalledWith(expect.objectContaining({ type: 'local', studioUrl: options.studioUrl, machineId: 'machine-secret' }))
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ token: 'new-token', issuedAt: expect.any(String) }))
  })

  it('keeps permissions saved while the pairing waited for approval', async () => {
    const saved = { ...credentials, projects: { '/project': { allowWrite: false } } }
    using project = stubProject({ stored: saved })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()

    await login(options, { previousCredentials: { ...credentials, projects: { '/project': { allowWrite: true } } } })

    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ projects: saved.projects }))
  })

  it('pairs with a new runner key and stores it with the token', async () => {
    using project = stubProject()
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()

    const stored = await login(options)

    expect(stored.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----/)
    expect(pairRunner).toHaveBeenCalledWith(expect.objectContaining({ privateKey: stored.privateKey }))
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ token: 'new-token', privateKey: stored.privateKey }))
  })

  it('shows the code with its link, copies it in the background, and stores the organization', async () => {
    using project = stubProject()
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args.join(' ')))
    mockPairing(credentials.runnerId, 'kubb-labs')

    await login(options)

    const output = lines.join('\n')
    expect(output).toContain('Pair this machine')
    expect(output).toContain('https://studio/pair')
    expect(output).toContain('ABCD-EFGH')
    expect(output).toContain('expires in 1:00')
    expect(output).toContain('Paired as demo · org kubb-labs')
    expect(project.copy).toHaveBeenCalledWith('ABCD-EFGH')
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ organizationSlug: 'kubb-labs' }))
  })
})

describe('resolvePermissions', () => {
  it('asks once in one list, with nothing checked, and writes every answer', async () => {
    using project = stubProject()
    multiselect.mockResolvedValueOnce(['allowReadInput', 'allowWrite', 'allowExec'])

    const answers = {
      allowRead: false,
      allowReadInput: true,
      allowWrite: true,
      allowConfigEdit: false,
      allowAdd: false,
      allowUpdate: false,
      allowRemove: false,
      allowInputEdit: false,
      allowExec: true,
    }

    await expect(resolvePermissions(options, credentials)).resolves.toEqual(answers)
    expect(multiselect).toHaveBeenCalledOnce()
    expect(multiselect.mock.calls[0]?.[0]).toMatchObject({ message: 'What may Kubb Studio do in this project?' })
    expect(multiselect.mock.calls[0]?.[0].initialValues).toBeUndefined()
    expect(project.write).toHaveBeenCalledTimes(1)
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ projects: { [process.cwd()]: answers } }))
  })

  it('names the config the project actually has, not the default', async () => {
    using _project = stubProject()

    await resolvePermissions(options, credentials, 'configs/kubb.config.mjs')

    expect(multiselect.mock.calls[0]?.[0].options.map(({ label }) => label)).toContain('Change configs/kubb.config.mjs')
  })

  it('asks nothing again once the project answered, and never stores a flag-granted permission', async () => {
    using project = stubProject()
    const remembered = {
      allowRead: false,
      allowReadInput: false,
      allowWrite: false,
      allowConfigEdit: false,
      allowAdd: false,
      allowUpdate: false,
      allowRemove: false,
      allowInputEdit: false,
      allowExec: false,
    }
    const stored: Credentials = { ...credentials, projects: { [process.cwd()]: remembered } }

    await expect(resolvePermissions({ ...options, permission: { ...options.permission, allowExec: true } }, stored)).resolves.toEqual({
      ...remembered,
      allowExec: true,
    })
    expect(multiselect).not.toHaveBeenCalled()
    expect(project.write).not.toHaveBeenCalled()
  })

  it('stores answers under the project root', async () => {
    using project = stubProject()
    using _root = vi.spyOn(credentialsStore, 'getProjectRoot').mockReturnValue('/project')
    multiselect.mockResolvedValueOnce(['allowRead'])
    await resolvePermissions(options, credentials)
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ projects: { '/project': expect.objectContaining({ allowRead: true }) } }))
  })

  it('asks every permission again on edit, with the saved ones checked, and replaces them', async () => {
    using project = stubProject()
    const stored: Credentials = { ...credentials, projects: { [process.cwd()]: { ...options.permission, allowRead: true, allowWrite: true } } }
    multiselect.mockResolvedValueOnce(['allowRead', 'allowExec'])

    await expect(resolvePermissions(options, stored, undefined, { edit: true })).resolves.toEqual({ ...options.permission, allowRead: true, allowExec: true })
    expect(multiselect.mock.calls[0]?.[0].options).toHaveLength(Object.keys(options.permission).length)
    expect(multiselect.mock.calls[0]?.[0].initialValues).toEqual(['allowRead', 'allowWrite'])
    expect(project.write).toHaveBeenCalledWith(
      expect.objectContaining({ projects: { [process.cwd()]: { ...options.permission, allowRead: true, allowExec: true } } }),
    )
  })

  it('saves nothing when the edit list is canceled', async () => {
    using project = stubProject()
    vi.mocked(prompts.isCancel).mockReturnValueOnce(true)

    await expect(resolvePermissions(options, credentials, undefined, { edit: true })).rejects.toThrow('Permissions are unchanged')
    expect(project.write).not.toHaveBeenCalled()
  })
})

/** Makes stdin look like a terminal without touching the real one. */
function fakeTty() {
  const stdin = process.stdin as NodeJS.ReadStream & { setRawMode?: (mode: boolean) => NodeJS.ReadStream }
  const original = { isTTY: stdin.isTTY, setRawMode: stdin.setRawMode }
  const setRawMode = vi.fn(() => stdin)
  const resume = vi.spyOn(stdin, 'resume').mockImplementation(() => stdin)
  const pause = vi.spyOn(stdin, 'pause').mockImplementation(() => stdin)
  Object.defineProperty(stdin, 'isTTY', { value: true, configurable: true })
  stdin.setRawMode = setRawMode

  return {
    setRawMode,
    [Symbol.dispose]() {
      Object.defineProperty(stdin, 'isTTY', { value: original.isTTY, configurable: true })
      stdin.setRawMode = original.setRawMode
      resume.mockRestore()
      pause.mockRestore()
    },
  }
}

const connected: RunnerEvent = {
  type: 'studio:connected',
  data: {
    url: options.studioUrl,
    versions: { studio: '1.0.0', kubb: '5.0.0', runner: '0.0.0' },
    runner: { slug: 'slug' },
    studioVersion: '1.0.0',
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
 * A `connectRunner` stand-in. Each call runs the next queued attempt: `rejected` throws what the
 * runtime throws when Studio turns the token down, `connected then rejected` announces the
 * session before it throws, and a call past the queue returns like a shutdown.
 */
function mockConnection(...attempts: Array<'rejected' | 'connected then rejected'>) {
  const calls: Array<ConnectRunnerOptions> = []

  vi.mocked(connectRunner).mockImplementation((connectOptions) =>
    connection(async function* () {
      // The token as the socket would read it when it opens.
      calls.push({ ...connectOptions, token: typeof connectOptions.token === 'function' ? await connectOptions.token() : connectOptions.token })
      const attempt = attempts[calls.length - 1]
      if (!attempt) return
      if (attempt === 'connected then rejected') yield connected
      throw new InvalidRunnerTokenError(options.studioUrl)
    }),
  )

  return calls
}

describe('connect', () => {
  it('forgets a rejected token on a run that cannot pair again, and says how to pair', async () => {
    using project = stubProject({ stored: credentials, ci: true })
    mockConnection('rejected')

    await expect(connect(options)).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_STUDIO_REFUSED', help: 'Run `kubb studio pair --url http://localhost:3000` to pair again.' },
    })
    expect(project.clear).toHaveBeenCalled()
  })

  it('lets the runner load @kubb/build for a build Studio asks for', async () => {
    using _project = stubProject({ stored: credentials })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const calls = mockConnection()

    await connect(options)
    await calls[0]?.loadBuild?.()

    expect(loadBuild).toHaveBeenCalledWith({ roots: ['/project', process.cwd()] })
  })

  it('hands the runner a @kubb/build whose createBuild fits what the runner calls', () => {
    expectTypeOf<BuildModule>().toExtend<BuildModule>()
  })

  it('leaves --url out of the pairing hint for the hosted Studio', async () => {
    const hosted = { ...options, studioUrl: 'https://kubb.studio' }
    using _project = stubProject({ stored: { ...credentials, studioUrl: hosted.studioUrl }, ci: true })
    mockConnection('rejected')

    await expect(connect(hosted)).rejects.toMatchObject({ diagnostic: { help: 'Run `kubb studio pair` to pair again.' } })
  })

  it('pairs again interactively and carries saved permissions forward for the same runner identity', async () => {
    using project = stubProject({ stored: { ...credentials, projects: { [process.cwd()]: { allowWrite: true } } } })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()
    const calls = mockConnection('rejected')

    await connect(options)

    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ token: 'new-token', projects: { [process.cwd()]: { allowWrite: true } } }))
    expect(calls.map(({ token }) => token)).toStrictEqual(['token', 'new-token'])
  })

  it('does not carry saved permissions forward when the new runner identity differs', async () => {
    using project = stubProject({ stored: { ...credentials, projects: { [process.cwd()]: { allowWrite: true } } } })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing('a-different-runner')
    const calls = mockConnection('rejected')

    await connect(options)

    const written = project.write.mock.calls.map(([call]) => call).find((call) => call.token === 'new-token')
    expect(written?.projects).toBeUndefined()
    // The permissions were granted to the previous runner, so the new one is asked again rather
    // than inheriting them.
    expect(calls[1]?.permissions).toMatchObject({ allowWrite: false })
  })

  it('exits cleanly when the user cancels pairing again', async () => {
    using _project = stubProject({ stored: credentials })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.mocked(pairRunner).mockRejectedValue(new PairingCanceledError())
    mockConnection('rejected')

    await expect(connect(options)).resolves.toBeUndefined()
    expect(connectRunner).toHaveBeenCalledOnce()
  })

  it('stops instead of pairing forever when the newly approved token is rejected before it connects', async () => {
    using _project = stubProject({ stored: credentials })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()
    mockConnection('rejected', 'rejected')

    await expect(connect(options)).rejects.toThrow(/rejected the newly approved token/)
    expect(pairRunner).toHaveBeenCalledTimes(1)
  })

  it('pairs again for a later rejection once the new token has connected', async () => {
    using _project = stubProject({ stored: credentials })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    mockPairing()
    mockConnection('rejected', 'connected then rejected')

    await connect(options)

    expect(pairRunner).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['issued more than a day ago', { issuedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() }],
    ['stored by a release without token refresh', { issuedAt: undefined }],
  ])('refreshes a token %s before it connects, and stores the new one', async (_case, issued) => {
    using project = stubProject({ stored: { ...credentials, ...issued } })
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'refreshed-token' })
    const calls = mockConnection()
    const onCredentials = vi.fn()

    await connect(options, { onCredentials })

    expect(renewRunnerToken).toHaveBeenCalledWith(expect.objectContaining({ studioUrl: options.studioUrl, token: 'token', machineId: 'machine-secret' }))
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ token: 'refreshed-token', issuedAt: expect.any(String) }))
    expect(calls.map(({ token }) => token)).toStrictEqual(['refreshed-token'])
    expect(onCredentials).toHaveBeenCalledWith(expect.objectContaining({ token: 'refreshed-token' }))
  })

  it('does not store a refreshed token over credentials another pairing replaced', async () => {
    const stale = { ...credentials, issuedAt: undefined }
    using project = stubProject({ stored: stale })
    vi.mocked(credentialsStore.readCredentials)
      .mockResolvedValueOnce(stale)
      .mockResolvedValue({ ...stale, token: 'paired-elsewhere' })
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'refreshed-token' })
    mockConnection()

    await connect(options)

    expect(project.write).not.toHaveBeenCalledWith(expect.objectContaining({ token: 'refreshed-token' }))
  })

  it('hands the stored runner key to the connection and the refresh, and connects without one when it has none', async () => {
    using _project = stubProject({ stored: { ...credentials, issuedAt: undefined, privateKey: 'pem' } })
    const calls = mockConnection()

    await connect(options)

    expect(calls[0]?.privateKey).toBe('pem')
    expect(renewRunnerToken).toHaveBeenCalledWith(expect.objectContaining({ privateKey: 'pem' }))

    using _old = stubProject({ stored: credentials })
    const old = mockConnection()
    await connect(options)
    expect(old[0]?.privateKey).toBeUndefined()
  })

  it('keeps a token issued within the day, and refreshes it once a day while connected', async () => {
    using project = stubProject({ stored: credentials })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'refreshed-token' })
    let readToken: (() => string | Promise<string>) | undefined
    vi.mocked(connectRunner).mockImplementation(({ token }) =>
      connection(async () => {
        readToken = token as () => string
        expect(renewRunnerToken).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)
      }),
    )

    try {
      await connect(options)
    } finally {
      vi.useRealTimers()
    }

    expect(renewRunnerToken).toHaveBeenCalledOnce()
    expect(project.write).toHaveBeenCalledWith(expect.objectContaining({ token: 'refreshed-token' }))
    // The next socket opens with the refreshed token.
    expect(await readToken?.()).toBe('refreshed-token')
  })

  it('trades a rejected token in once before it asks for a new pairing', async () => {
    using project = stubProject({ stored: credentials })
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'refreshed-token' })
    const calls = mockConnection('rejected')

    await connect(options)

    expect(renewRunnerToken).toHaveBeenCalledOnce()
    expect(pairRunner).not.toHaveBeenCalled()
    expect(project.clear).not.toHaveBeenCalled()
    expect(calls.map(({ token }) => token)).toStrictEqual(['token', 'refreshed-token'])
  })

  it('logs Studio commands and warnings through the plain logger when it runs as the background worker', async () => {
    using _project = stubProject({ stored: credentials })
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args.join(' ')))
    const states: Array<string> = []

    vi.mocked(connectRunner).mockImplementation(() =>
      connection(async function* () {
        yield connected
        yield { type: 'studio:message', data: { level: 'warn', message: 'Ignored the spec from Studio' }, timestamp: 0 }
        yield { type: 'studio:request:done', data: { request: 'generate', info: '1 plugin, in memory', success: true }, timestamp: 0 }
      }),
    )

    await connect(options, { onState: (state) => void states.push(state) })

    const output = lines.join('\n')
    expect(states).toContain('connected')
    expect(output).toContain('generate')
    expect(output).toContain('Ignored the spec from Studio')
    expect(output).toContain('1 plugin, in memory')
  })

  it('prints the runner ID, the project, and its permissions once connected', async () => {
    using _project = stubProject({ stored: { ...credentials, projects: { [process.cwd()]: { allowRead: true, allowReadInput: true } } } })
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args.join(' ')))
    vi.mocked(connectRunner).mockImplementation(() =>
      connection(async function* () {
        yield connected
      }),
    )

    await connect(options)

    const printed = lines.map((line) => stripVTControlCharacters(line)).join('\n')
    expect(printed).toContain(`Runner ID  ${credentials.runnerId}`)
    expect(printed).toContain(`Project  ${path.basename(process.cwd())}   read source · read input`)
  })

  it('hands the session to the background worker when b is pressed', async () => {
    using _project = stubProject({ stored: credentials })
    using _tty = fakeTty()
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using startWorker = vi.spyOn(background, 'startWorker').mockResolvedValue(undefined)
    vi.mocked(connectRunner).mockImplementation(({ signal }) =>
      connection(async function* () {
        yield connected
        process.stdin.emit('data', Buffer.from('b'))
        expect(signal?.aborted).toBe(true)
      }),
    )

    await connect(options)

    expect(startWorker).toHaveBeenCalledWith(options, expect.any(Function))
    expect(process.exitCode).toBeUndefined()
  })

  it('exits with code 130 when Ctrl+C disconnects', async () => {
    using _project = stubProject({ stored: credentials })
    using _tty = fakeTty()
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.mocked(connectRunner).mockImplementation(({ signal }) =>
      connection(async function* () {
        yield connected
        process.stdin.emit('data', Buffer.from('\u0003'))
        expect(signal?.aborted).toBe(true)
      }),
    )

    await connect(options)

    expect(process.exitCode).toBe(130)
    process.exitCode = undefined
  })

  it.each([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGTERM', code: 143 },
  ] as const)('exits with code $code on $signal', async ({ signal: name, code }) => {
    using _project = stubProject({ stored: credentials })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.mocked(connectRunner).mockImplementation(({ signal }) =>
      connection(async () => {
        process.emit(name)
        expect(signal?.aborted).toBe(true)
      }),
    )

    await connect(options)

    expect(process.exitCode).toBe(code)
    process.exitCode = undefined
  })
})

describe('pairing code', () => {
  const pairingCode = `kubb_pair_${'x'.repeat(43)}`
  const writeOnly = { ...options, permission: { ...options.permission, allowWrite: true } }
  const runner = { id: 'mcp-runner', slug: 'brave-otter', name: 'demo' }

  function captureOutput() {
    const lines: Array<string> = []
    const capture = (...args: Array<unknown>) => void lines.push(args.map(String).join(' '))
    const log = vi.spyOn(console, 'log').mockImplementation(capture)
    const error = vi.spyOn(console, 'error').mockImplementation(capture)
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      capture(chunk)
      return true
    })
    return {
      text: () => lines.join('\n'),
      [Symbol.dispose]() {
        for (const spy of [log, error, stdout]) spy.mockRestore()
      },
    }
  }

  it('redeems the code instead of a browser pairing, stores the token, and connects with the flags alone', async () => {
    vi.stubEnv(PAIRING_CODE_ENV, pairingCode)
    using project = stubProject({ stored: credentials, tty: true })
    using output = captureOutput()
    using open = vi.spyOn(utils, 'openInBrowser').mockImplementation(() => {})
    vi.mocked(redeemPairingCode).mockResolvedValueOnce({ token: 'mcp-token', expiresIn: 3600, runner })
    const calls = mockConnection()

    await connect({ ...writeOnly, autoOpen: true })

    expect(redeemPairingCode).toHaveBeenCalledWith(
      expect.objectContaining({ studioUrl: options.studioUrl, pairingCode, machineId: 'machine-secret', privateKey: expect.stringMatching(/PRIVATE KEY/) }),
    )
    expect(pairRunner).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    // No person is there to answer, so the permission list is never shown.
    expect(multiselect).not.toHaveBeenCalled()
    expect(project.write).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'mcp-token', runnerId: 'mcp-runner', pairedWith: 'code', issuedAt: expect.any(String), expiresAt: expect.any(String) }),
    )
    const stored = vi.mocked(project.write).mock.calls[0]![0]
    expect(Date.parse(stored.expiresAt!) - Date.parse(stored.issuedAt!)).toBe(3600 * 1000)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ token: 'mcp-token', privateKey: stored.privateKey })
    expect(calls[0]?.permissions).toStrictEqual(writeOnly.permission)
    expect(process.env[PAIRING_CODE_ENV]).toBeUndefined()
    expect(output.text()).not.toContain(pairingCode)
  })

  it('takes the code out of the environment, so a second preparation does not send it again', async () => {
    vi.stubEnv(PAIRING_CODE_ENV, pairingCode)
    using _project = stubProject()
    using _output = captureOutput()
    vi.mocked(redeemPairingCode).mockResolvedValueOnce({ token: 'mcp-token', expiresIn: 3600, runner })

    await prepareConnection(writeOnly)
    vi.mocked(credentialsStore.readCredentials).mockResolvedValue({ ...credentials, token: 'mcp-token', pairedWith: 'code' })
    await prepareConnection(writeOnly)

    expect(redeemPairingCode).toHaveBeenCalledOnce()
  })

  it('redeems the code in CI, where a browser pairing is refused', async () => {
    vi.stubEnv(PAIRING_CODE_ENV, pairingCode)
    using _project = stubProject({ ci: true, tty: false })
    using _output = captureOutput()
    vi.mocked(redeemPairingCode).mockResolvedValueOnce({ token: 'mcp-token', expiresIn: 3600, runner })

    await expect(prepareConnection(writeOnly)).resolves.toMatchObject({ credentials: { token: 'mcp-token' } })
  })

  it.each([
    ['invalid_grant', 'already used'],
    ['expired_token', 'expired'],
    ['access_denied', 'MCP runner limit'],
  ] as const)('prints a clear message for %s, exits non-zero, and keeps the code out of the output', async (code, message) => {
    vi.stubEnv(PAIRING_CODE_ENV, pairingCode)
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    using project = stubProject()
    using output = captureOutput()
    vi.mocked(redeemPairingCode).mockRejectedValueOnce(new PairingCodeError({ code }))

    await runStudio({ ...writeOnly.permission, logLevel: 'silent' }, (resolved) => connect(resolved))

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(output.text()).toContain(message)
    expect(output.text()).not.toContain(pairingCode)
    expect(redeemPairingCode).toHaveBeenCalledOnce()
    expect(pairRunner).not.toHaveBeenCalled()
    expect(project.write).not.toHaveBeenCalled()
  })

  it('refuses a value that is not a pairing code without echoing it', async () => {
    vi.stubEnv(PAIRING_CODE_ENV, 'ghp_not-a-pairing-code')
    using _project = stubProject()

    const error = (await prepareConnection(writeOnly).catch((error: unknown) => error)) as Error

    expect(error.message).toContain('is not a Kubb Studio pairing code')
    expect(error.message).not.toContain('ghp_not-a-pairing-code')
    expect(redeemPairingCode).not.toHaveBeenCalled()
  })

  it('asks for a new code instead of a browser pairing when the token of a code pairing is rejected', async () => {
    using project = stubProject({ stored: { ...credentials, pairedWith: 'code' } })
    using _output = captureOutput()
    mockConnection('rejected', 'rejected')

    await expect(connect(writeOnly)).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_STUDIO_REFUSED', help: 'Ask the MCP client for a new pairing code.' },
    })
    expect(pairRunner).not.toHaveBeenCalled()
    expect(project.clear).toHaveBeenCalledWith('token')
  })
})
