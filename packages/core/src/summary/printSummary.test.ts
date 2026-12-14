import { describe, expect, it, vi } from 'vitest'
import { type GenerationResult, logLevel } from '../generationResult.ts'
import type { Config } from '../types.ts'
import { printSummary } from './printSummary.ts'

const config = { name: 'petstore', root: process.cwd(), output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config

function result(): GenerationResult {
  return { config, diagnostics: [], filesCreated: 2, status: 'success', hrStart: process.hrtime() }
}

describe('printSummary', () => {
  it.each([
    { audience: 'agent' as const, verdict: 0, headline: /^✓ kubb generate · 2 files · / },
    { audience: 'human' as const, verdict: 1, headline: /^✓ Generated 2 files/ },
  ])('puts the $audience verdict on line $verdict of the summary', ({ audience, verdict, headline }) => {
    const rendered: Array<ReadonlyArray<string>> = []
    printSummary(result(), { logLevel: logLevel.info, render: (lines) => void rendered.push(lines), audience })

    expect(rendered).toHaveLength(1)
    expect(rendered[0]?.[verdict]).toMatch(headline)
  })

  it('prints the agent summary as one block of bare lines without a render', () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    printSummary(result(), { logLevel: logLevel.info, audience: 'agent' })

    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls[0]?.[0]).toMatch(/^✓ kubb generate · 2 files · .+\nconfig: petstore\noutput: \.\/src\/gen/)
  })

  it('prints the human summary under a blank line and the config name without a render', () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    printSummary(result(), { logLevel: logLevel.info })

    expect(log.mock.calls.slice(0, 2).map(([line]) => line)).toStrictEqual(['', expect.stringContaining('petstore')])
  })

  it.each(['agent', 'human'] as const)('prints nothing for the %s at silent', (audience) => {
    const render = vi.fn()

    printSummary(result(), { logLevel: logLevel.silent, render, audience })

    expect(render).not.toHaveBeenCalled()
  })
})
