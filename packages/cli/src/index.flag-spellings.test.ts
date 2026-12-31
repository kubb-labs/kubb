import { afterEach, describe, expect, it, vi } from 'vitest'

const { runGenerate } = vi.hoisted(() => ({
  runGenerate: vi.fn(async (_options: { logLevel?: string }) => undefined),
}))

vi.mock('./commands/generate/run-generate.ts', () => ({
  run: runGenerate,
}))

describe('multi-word flag spellings', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    runGenerate.mockClear()
  })

  it('resolves --log-level to the same value as its other spelling', async () => {
    using _error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')

    const { run } = await import('./index.ts')
    await run(['generate', '--log-level', 'verbose'])

    expect(runGenerate.mock.calls[0]?.[0].logLevel).toBe('verbose')
  })
})
