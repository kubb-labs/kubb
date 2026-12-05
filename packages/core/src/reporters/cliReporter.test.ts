import { describe, expect, it, vi } from 'vitest'
import { type GenerationResult, logLevel } from '../createReporter.ts'
import type { Config } from '../types.ts'
import { createCliReporter } from './cliReporter.ts'

const config = { name: 'petstore', root: process.cwd(), output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config

function result(): GenerationResult {
  return { config, diagnostics: [], filesCreated: 2, status: 'success', hrStart: process.hrtime() }
}

describe('createCliReporter', () => {
  it.each([
    { audience: 'agent' as const, verdict: 0, headline: /^✓ kubb generate · 2 files · / },
    { audience: 'human' as const, verdict: 1, headline: /^✓ Generated 2 files/ },
  ])('puts the $audience verdict on line $verdict of the summary', async ({ audience, verdict, headline }) => {
    const rendered: Array<ReadonlyArray<string>> = []
    const reporter = createCliReporter({ render: (lines) => void rendered.push(lines), audience })

    await reporter.report(result(), { logLevel: logLevel.info })

    expect(rendered).toHaveLength(1)
    expect(rendered[0]?.[verdict]).toMatch(headline)
  })

  it('prints the agent summary as one block of bare lines without a render', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await createCliReporter({ audience: 'agent' }).report(result(), { logLevel: logLevel.info })

    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls[0]?.[0]).toMatch(/^✓ kubb generate · 2 files · .+\nconfig: petstore\noutput: \.\/src\/gen/)
  })

  it('prints the human summary under a blank line and the config name without a render', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await createCliReporter().report(result(), { logLevel: logLevel.info })

    expect(log.mock.calls.slice(0, 2).map(([line]) => line)).toStrictEqual(['', expect.stringContaining('petstore')])
  })

  it.each(['agent', 'human'] as const)('prints nothing for the %s at silent', async (audience) => {
    const render = vi.fn()

    await createCliReporter({ render, audience }).report(result(), { logLevel: logLevel.silent })

    expect(render).not.toHaveBeenCalled()
  })
})
