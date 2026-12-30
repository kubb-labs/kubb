import path from 'node:path'
import { Hookable, type KubbHooks } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunnerBuildOptions } from './buildRun.ts'
import { type ConnectRunnerOptions, runConnection } from './connect.ts'
import { type RunnerApi, RunnerMessage, type RunnerPermissions } from './protocol.ts'
import type { OpenRpc } from './session.ts'
import type { RunnerEvent } from './runnerEvents.ts'
import { projectConfig } from './testing.ts'

vi.mock('../package.json', () => ({ version: '5.0.0-test' }))

const raw = vi.hoisted(() => vi.fn())
vi.mock('ofetch', () => ({ ofetch: { raw } }))

const studioUrl = 'https://studio.test'
const published = {
  id: 'b1',
  name: '@acme/api',
  version: '1.2.0',
  integrity: null,
  runner: { id: 'r1', name: 'Managed', slug: 'managed' },
  url: '/packages/managed/@acme/api.tgz',
  buildIdUrl: '/builds/b1',
  createdAt: '2026-12-09T00:00:00.000Z',
  expiresAt: '2027-01-09T00:00:00.000Z',
}
const cleanups: Array<() => Promise<void>> = []

/** A `@kubb/build` whose `publish()` resolves `published`, recording the options `createBuild` got. */
function fakeBuild() {
  const createBuild = vi.fn((_options: RunnerBuildOptions) => ({ publish: vi.fn().mockResolvedValue(published) }))
  return { createBuild, loadBuild: async () => ({ createBuild }) }
}

beforeEach(() => {
  raw.mockResolvedValue({ ok: true, status: 200, _data: { token: 'kubb_ci_run_key', expiresIn: 3600 } })
})

afterEach(async () => {
  vi.clearAllMocks()
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()))
})

type ConnectOptions = Partial<ConnectRunnerOptions> & { managed?: boolean; onEvent?: (event: RunnerEvent) => void }

async function connect({ managed, onEvent = () => {}, ...overrides }: ConnectOptions = {}): Promise<RunnerApi> {
  const runners: Array<RunnerApi> = []
  const openRpc: OpenRpc = ({ runner }) => {
    runners.push(runner)
    const closed = Promise.withResolvers<{ code: number; reason: string }>()
    return {
      studio: { ping: vi.fn().mockResolvedValue(undefined) },
      opened: Promise.resolve(),
      closed: closed.promise,
      close: () => closed.resolve({ code: 1000, reason: '' }),
    }
  }
  const shutdown = new AbortController()
  const { events, closed } = runConnection({
    options: {
      token: 'token',
      studioUrl,
      configPath: 'kubb.config.ts',
      version: '2.0.0',
      root: '/project',
      runnerType: 'managed',
      permissions: { allowWrite: true, allowExec: true } satisfies Partial<RunnerPermissions>,
      loadConfigs: async () => [projectConfig()],
      hooks: new Hookable<KubbHooks>(),
      signal: shutdown.signal,
      ...overrides,
    },
    openRpc,
  })
  void (async () => {
    for await (const event of events) onEvent(event)
  })()
  cleanups.push(async () => {
    shutdown.abort()
    await closed.catch(() => {})
  })
  await vi.waitFor(() => expect(runners).toHaveLength(1))
  await runners[0]!.connect({ runner: { slug: 'managed' }, studioVersion: '1.0.0', managed: managed ?? (overrides.runnerType ?? 'managed') === 'managed' })

  return runners[0]!
}

describe('Runner.build', () => {
  it('swaps the ID token for a CI key and publishes with createBuild() and the run options', async () => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild })

    const result = await runner.build({ run: { id: 'run-1' }, idToken: 'id-token', bump: 'minor' }).result()

    expect(result).toEqual({ build: published })
    expect(raw).toHaveBeenCalledWith(
      'https://api.studio.test/v1/ci/token',
      expect.objectContaining({ method: 'POST', body: { token: 'id-token' }, redirect: 'error' }),
    )
    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({
        studioUrl,
        apiKey: 'kubb_ci_run_key',
        id: 'studio:run-1',
        bump: 'minor',
        configs: [expect.objectContaining({ root: '/project' })],
      }),
    )
    expect(build.mock.calls[0]![0]).not.toHaveProperty('version')
  })

  it('resolves a relative config root from the project root, not the working directory', async () => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild, loadConfigs: async () => [{ ...projectConfig(), root: '.' }] })

    await runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()

    expect(build.mock.calls[0]![0].configs[0]!.root).toBe(path.resolve('/project'))
  })

  // The Docker runner starts as `user`, and only Studio knows that it hosts the runner.
  it.each([
    ['a managed runner on public addresses only', {}, { publicOnly: true }],
    ['a runner that only Studio calls managed on public addresses only', { runnerType: 'user' as const, managed: true }, { publicOnly: true }],
    ['a project runner on any address', { runnerType: 'user' as const }, undefined],
  ])('fetches the git input of %s', async (_label, options, git) => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild, ...options })

    await runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()

    expect(build.mock.calls[0]![0].git).toStrictEqual(git)
  })

  it('passes an exact version', async () => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild })

    await runner.build({ run: { id: 'run-1' }, idToken: 'id-token', version: '2.0.0' }).result()

    expect(build).toHaveBeenCalledWith(expect.objectContaining({ version: '2.0.0' }))
  })

  it('turns off the formatter, the linter and postGenerate without allowExec', async () => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild, permissions: { allowWrite: true } })

    await runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()

    expect(build.mock.calls[0]![0].configs[0]!.output).toMatchObject({ format: false, lint: false, postGenerate: [] })
  })

  it('refuses a build without allowWrite', async () => {
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild, permissions: {} })

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()).rejects.toThrow(RunnerMessage.BUILD_NOT_ALLOWED)
    expect(raw).not.toHaveBeenCalled()
    expect(build).not.toHaveBeenCalled()
  })

  it('refuses a build when the host loads no @kubb/build', async () => {
    const runner = await connect()

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()).rejects.toThrow(RunnerMessage.BUILD_UNAVAILABLE)
  })

  it('refuses both bump and version, and a missing ID token', async () => {
    const runner = await connect({ loadBuild: fakeBuild().loadBuild })

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token', bump: 'patch', version: '1.0.0' }).result()).rejects.toThrow(
      RunnerMessage.BUILD_REQUEST_INVALID,
    )
    await expect(runner.build({ run: { id: 'run-1' }, idToken: '' }).result()).rejects.toThrow(RunnerMessage.BUILD_REQUEST_INVALID)
  })

  it('fails without building when Studio refuses the ID token', async () => {
    raw.mockResolvedValue({ ok: false, status: 401, _data: { message: 'Not a valid ID token' } })
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild })

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()).rejects.toThrow('status 401')
    // The ID token is single-use, so the runner does not retry the exchange.
    expect(raw).toHaveBeenCalledTimes(1)
    expect(build).not.toHaveBeenCalled()
  })

  it('keeps Studio control characters and long text out of the refusal message', async () => {
    raw.mockResolvedValue({ ok: false, status: 403, _data: { message: `\u001b[31mNo\u001b[0m ${'x'.repeat(500)}` } })
    const runner = await connect({ loadBuild: fakeBuild().loadBuild })

    const error = await runner
      .build({ run: { id: 'run-1' }, idToken: 'id-token' })
      .result()
      .then(
        () => new Error('resolved'),
        (error: Error) => error,
      )

    expect(error.message).toContain('(status 403): No x')
    expect(error.message).not.toContain('\u001b')
    expect(error.message.length).toBeLessThan(300)
  })

  it('ignores a Studio message that is not a string', async () => {
    raw.mockResolvedValue({ ok: false, status: 500, _data: { message: { nested: true } } })
    const runner = await connect({ loadBuild: fakeBuild().loadBuild })

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token' }).result()).rejects.toThrow(/status 500\)$/)
  })

  it('refuses a version longer than semver allows', async () => {
    const runner = await connect({ loadBuild: fakeBuild().loadBuild })

    await expect(runner.build({ run: { id: 'run-1' }, idToken: 'id-token', version: '1'.repeat(300) }).result()).rejects.toThrow(
      RunnerMessage.BUILD_REQUEST_INVALID,
    )
  })

  it.each([
    ['publishes', undefined],
    ['fails', new Error('Upload failed')],
  ])('keeps the ID token and the CI key out of every event and error when the build %s', async (_name, failure) => {
    const heard: Array<RunnerEvent> = []
    const createBuild = vi.fn((options: RunnerBuildOptions) => ({
      publish: async () => {
        options.run?.emit({ type: 'kubb:message', data: { level: 'info', message: 'packing' } })
        if (failure) throw failure
        return published
      },
    }))
    const runner = await connect({ onEvent: (event) => void heard.push(event), loadBuild: async () => ({ createBuild }) })

    const run = runner.build({ run: { id: 'run-1' }, idToken: 'id-token-secret', requestedBy: 'Ada' })
    const [events, outcome] = await Promise.all([
      Array.fromAsync(await run.events()).catch((error: unknown) => [error]),
      run.result().catch((error: Error) => error.message),
    ])

    const ended = heard.find((event) => event.type === 'studio:request:done')
    expect(ended?.data).toEqual({ request: 'build', message: expect.any(String), requestedBy: 'Ada', status: failure ? 'failed' : 'success' })
    expect(heard).toContainEqual(expect.objectContaining({ type: 'kubb:message', data: { level: 'info', message: 'packing' } }))
    const seen = JSON.stringify([heard, events, outcome], (_key, value) => (value instanceof Error ? value.message : value))
    expect(seen).not.toContain('id-token-secret')
    expect(seen).not.toContain('kubb_ci_run_key')
  })

  it('refuses a second build and a generation while a build runs', async () => {
    const publishing = Promise.withResolvers<typeof published>()
    const createBuild = vi.fn(() => ({ publish: () => publishing.promise }))
    const runner = await connect({ loadBuild: async () => ({ createBuild }) })

    const first = runner.build({ run: { id: 'run-1' }, idToken: 'id-token' })
    await vi.waitFor(() => expect(createBuild).toHaveBeenCalled())

    await expect(runner.build({ run: { id: 'run-2' }, idToken: 'id-token' }).result()).rejects.toThrow(RunnerMessage.GENERATION_IN_PROGRESS)
    await expect(runner.startGeneration({ run: { id: 'run-3' }, config: {} }).result()).rejects.toThrow(RunnerMessage.GENERATION_IN_PROGRESS)
    publishing.resolve(published)
    await expect(first.result()).resolves.toEqual({ build: published })
  })

  it('aborts the token exchange on cancel()', async () => {
    raw.mockImplementation(
      (_url: string, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    )
    const { createBuild: build, loadBuild } = fakeBuild()
    const runner = await connect({ loadBuild })

    const run = runner.build({ run: { id: 'run-1' }, idToken: 'id-token' })
    await vi.waitFor(() => expect(raw).toHaveBeenCalled())
    await run.cancel()

    await expect(run.result()).rejects.toThrow('Build canceled')
    expect(build).not.toHaveBeenCalled()
  })

  it('aborts the publish on cancel()', async () => {
    const createBuild = vi.fn(({ signal }: RunnerBuildOptions) => ({
      publish: () => new Promise<typeof published>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
    }))
    const runner = await connect({ loadBuild: async () => ({ createBuild }) })

    const run = runner.build({ run: { id: 'run-1' }, idToken: 'id-token' })
    await vi.waitFor(() => expect(createBuild).toHaveBeenCalled())
    await run.cancel()

    await expect(run.result()).rejects.toThrow('Build canceled')
  })
})
