import { describe, expect, it } from 'vitest'
import type { Config } from '@kubb/core'
import type { GenerationResult } from './result.ts'
import { buildReport } from './report.ts'
import { formatSummary } from './summary.ts'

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

const changes = { added: 1, modified: 2, deleted: 1, additions: 5, deletions: 3 }
const staleFile = { path: 'src/gen/pet.ts', status: 'modified' as const, additions: 1, deletions: 1 }

describe('formatSummary', () => {
  it('ends a run with the verdict, the kinds of change, and the Finished line', () => {
    const lines = summary({ filesUnchanged: 70, filesFromLockfile: 3, fileChanges: changes })

    expect(lines[1]).toBe('✓ Generated 4 files · 70 unchanged (3 via kubb-lock.json)')
    expect(lines[2]).toBe('  1 added · 2 modified · 1 deleted · +5 −3')
    expect(lines[3]).toMatch(/^ {2}Finished in .+ · \/tmp\/src\/gen · 2 plugins$/)
  })

  it.each([
    ['no file changes were collected', {}, '✓ Generated 4 files'],
    ['a check finds everything up to date', { check: { changed: false, files: [] }, filesFromLockfile: 2 }, '✓ 4 files up to date · 2 via kubb-lock.json'],
    ['a check finds stale files', { check: { changed: true, files: [staleFile] }, filesUnchanged: 3 }, '✗ 1 file out of date · 3 up to date'],
  ] satisfies Array<[string, Partial<GenerationResult>, string]>)('names the outcome when %s', (_name, overrides, expected) => {
    expect(summary(overrides)).toContain(expected)
  })

  it('names the errors and the failed plugins of a failed run', () => {
    const lines = summary({ status: 'failed', diagnostics: [{ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet', plugin: 'plugin-ts' }] })

    expect(lines[1]).toBe('✗ Generation failed · 1 error · plugin-ts failed')
    expect(lines.at(-1)).toContain('1 of 2 plugins failed')
  })

  it('lists each out-of-date file and puts the lockfile warning before the verdict', () => {
    const lines = summary({ check: { changed: true, files: [staleFile], lockfile: 'missing' } })

    expect(lines.slice(1, 3)).toStrictEqual(['  modified  src/gen/pet.ts  +1 −1', ''])
    expect(lines[3]).toMatch(/^⚠ No readable kubb-lock.json/)
    expect(lines[5]).toBe('✗ 1 file out of date')
    expect(lines[6]).toBe('  Run `kubb generate` to update them.')
  })
})
