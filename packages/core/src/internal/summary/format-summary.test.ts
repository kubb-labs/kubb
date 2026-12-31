import { describe, expect, it } from 'vitest'
import type { Config } from '../../index.ts'
import type { GenerationResult } from '../generation/generation-result.ts'
import { buildReport } from './report.ts'
import { formatSummary } from './format-summary.ts'

function summary(overrides: Partial<GenerationResult> = {}): Array<string> {
  const result: GenerationResult = {
    config: { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}, {}] } as unknown as Config,
    diagnostics: [],
    filesCreated: 4,
    status: 'success',
    duration: 12,
    ...overrides,
  }

  return formatSummary(buildReport(result), { showTimings: false })
}

const changedFiles = [
  { path: 'src/gen/tag.ts', status: 'added' as const },
  { path: 'src/gen/pet.ts', status: 'modified' as const },
  { path: 'src/gen/toy.ts', status: 'modified' as const },
  { path: 'src/gen/old.ts', status: 'deleted' as const },
]

describe('formatSummary', () => {
  it('ends a run with the verdict, the kinds of change, and the Finished line', () => {
    const lines = summary({ filesUnchanged: 70, changedFiles })

    expect(lines[1]).toBe('✓ Generated 4 files · 70 unchanged')
    expect(lines[2]).toBe('  1 added · 2 modified · 1 deleted')
    expect(lines[3]).toMatch(/^ {2}Finished in .+ · \/tmp\/src\/gen · 2 plugins$/)
  })

  it.each([
    ['nothing changed', { filesUnchanged: 4, changedFiles: [] }, '✓ Already up to date · 4 unchanged'],
    ['the output was not compared', {}, '✓ Generated 4 files'],
  ] satisfies Array<[string, Partial<GenerationResult>, string]>)('names the outcome when %s', (_name, overrides, expected) => {
    expect(summary(overrides)).toContain(expected)
  })

  it('names the errors and the failed plugins of a failed run', () => {
    const lines = summary({ status: 'failed', diagnostics: [{ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet', plugin: 'plugin-ts' }] })

    expect(lines[1]).toBe('✗ Generation failed · 1 error · plugin-ts failed')
    expect(lines.at(-1)).toContain('1 of 2 plugins failed')
  })
})
