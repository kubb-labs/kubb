import { describe, expect, it, vi } from 'vitest'
import type { Config } from '../../index.ts'
import type { GenerationResult } from '../generation/generation-result.ts'
import { logLevel } from '../generation/log-level.ts'
import { printSummary } from './print-summary.ts'

const config = { name: 'petstore', root: process.cwd(), output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config

function result(): GenerationResult {
  return { config, diagnostics: [], filesCreated: 2, status: 'success', duration: 12 }
}

describe('printSummary', () => {
  it('prints the agent summary as one block of bare lines without a render', () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    printSummary(result(), { logLevel: logLevel.info, audience: 'agent' })

    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls[0]?.[0]).toMatch(/^✓ kubb generate · 2 files built in memory · .+\nconfig: petstore\noutput: \.\/src\/gen/)
  })

  it('prints the human summary under a blank line and the config name without a render', () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    printSummary(result(), { logLevel: logLevel.info })

    expect(log.mock.calls.slice(0, 2).map(([line]) => line)).toStrictEqual(['', expect.stringContaining('petstore')])
  })

  it('prints nothing at silent', () => {
    const render = vi.fn()

    printSummary(result(), { logLevel: logLevel.silent, render })

    expect(render).not.toHaveBeenCalled()
  })
})
