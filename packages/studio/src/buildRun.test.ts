import { Hookable, type KubbHooks } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunnerBuildOptions } from './buildRun.ts'
import { type ConnectRunnerOptions, runConnection } from './connect.ts'
import { type RunnerApi, RunnerMessage, type RunnerPermissions } from './protocol.ts'
import type { OpenRpc } from './session.ts'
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

async function connect(overrides: Partial<ConnectRunnerOptions> = {}): Promise<RunnerApi> {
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
  const done = runConnection({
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
  cleanups.push(async () => {
    shutdown.abort()
    await done.catch(() => {})
  })
  await vi.waitFor(() => expect(runners).toHaveLength(1))
  await runners[0]!.connect({ runner: { slug: 'managed' }, studioVersion: '1.0.0', managed: true })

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
    expect(build).not.toHaveBeenCalled()
  })
})
