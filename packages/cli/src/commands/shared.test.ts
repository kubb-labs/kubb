import { afterEach, describe, expect, it, vi } from 'vitest'

const { runGenerate, runStudio } = vi.hoisted(() => ({
  runGenerate: vi.fn(async (_options: { logLevel?: string }) => undefined),
  runStudio: vi.fn((_ctx: { values: { packageVersion?: string } }) => undefined),
}))

vi.mock('../runners/generate/run.ts', () => ({
  run: runGenerate,
}))

vi.mock('@kubb/studio/cli', () => ({
  command: { name: 'studio', toKebab: true, args: { packageVersion: { type: 'string' } }, run: runStudio },
  routeStudioFlags: (args: Array<string>) => args,
}))

describe('multi-word flag spellings', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    runGenerate.mockClear()
    runStudio.mockClear()
  })

  it.each([
    { flag: '--log-level', argv: ['generate', '--log-level', 'verbose'], expected: 'verbose', resolve: () => runGenerate.mock.calls[0]?.[0].logLevel },
    {
      flag: '--package-version',
      argv: ['studio', '--package-version', '1.2.3'],
      expected: '1.2.3',
      resolve: () => runStudio.mock.calls[0]?.[0].values.packageVersion,
    },
  ])('resolves $flag to the same value as its other spelling', async ({ argv, expected, resolve }) => {
    using _error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')

    const { run } = await import('../index.ts')
    await run(argv)

    expect(resolve()).toBe(expected)
  })
})
