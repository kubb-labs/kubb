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

const changedFiles = [
  { path: 'src/gen/tag.ts', status: 'added' as const },
  { path: 'src/gen/pet.ts', status: 'modified' as const },
  { path: 'src/gen/toy.ts', status: 'modified' as const },
  { path: 'src/gen/old.ts', status: 'deleted' as const },
]
const staleFile = { path: 'src/gen/pet.ts', status: 'modified' as const, additions: 1, deletions: 1 }

describe('formatSummary', () => {
  it('ends a run with the verdict, the kinds of change, and the Finished line', () => {
    const lines = summary({ filesUnchanged: 70, filesFromLockfile: 3, changedFiles })

    expect(lines[1]).toBe('✓ Generated 4 files · 70 unchanged (3 via kubb-lock.json)')
    expect(lines[2]).toBe('  1 added · 2 modified · 1 deleted')
    expect(lines[3]).toMatch(/^ {2}Finished in .+ · \/tmp\/src\/gen · 2 plugins$/)
  })

  it.each([
    ['nothing changed', { filesUnchanged: 4, changedFiles: [] }, '✓ Already up to date · 4 unchanged'],
    ['the output was not compared', {}, '✓ Generated 4 files'],
    ['a dry run changes files', { dryRun: true, changedFiles }, '◇ Dry run: 4 files would change'],
    ['a dry run changes nothing', { dryRun: true, filesUnchanged: 4 }, '◇ Dry run: no files would change · 4 unchanged'],
    ['a check finds everything up to date', { check: {}, changedFiles: [], filesFromLockfile: 2 }, '✓ 4 files up to date · 2 via kubb-lock.json'],
    ['a check finds stale files', { check: {}, changedFiles: [staleFile], filesUnchanged: 3 }, '✗ 1 file out of date · 3 up to date'],
  ] satisfies Array<[string, Partial<GenerationResult>, string]>)('names the outcome when %s', (_name, overrides, expected) => {
    expect(summary(overrides)).toContain(expected)
  })

  it('names the errors and the failed plugins of a failed run', () => {
    const report = buildReport({
      config: { root: '/tmp', output: { path: 'src/gen' }, plugins: [{}, {}] } as unknown as Config,
      diagnostics: [{ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet', plugin: 'plugin-ts' }],
      filesCreated: 0,
      status: 'failed',
      duration: 12,
    })
    const lines = formatSummary({ ...report, plugins: { ...report.plugins, failed: ['plugin-ts'] } }, { showTimings: false })

    expect(lines[1]).toBe('✗ Generation failed · 1 error · plugin-ts failed')
    expect(lines.at(-1)).toContain('1 of 2 plugins failed')
  })

  it('lists each out-of-date file and puts the lockfile warning before the verdict', () => {
    const lines = summary({ check: { lockfile: 'missing' }, changedFiles: [staleFile] })

    expect(lines.slice(1, 3)).toStrictEqual(['  modified  src/gen/pet.ts  +1 −1', ''])
    expect(lines[3]).toMatch(/^⚠ No readable kubb-lock.json/)
    expect(lines[5]).toBe('✗ 1 file out of date')
    expect(lines[6]).toBe('  1 modified · +1 −1')
    expect(lines[7]).toBe('  Run `kubb generate` to update them.')
  })

  it('points to --no-lockfile when it is set', () => {
    const lines = summary({ check: { lockfile: 'disabled' }, changedFiles: [staleFile] })

    expect(lines.some((line) => line.startsWith('⚠ --no-lockfile is set'))).toBe(true)
  })

  it('adds up the lines of a dry run after the kinds of change', () => {
    const counted = { ...staleFile, path: 'src/gen/tag.ts', additions: 4, deletions: 0 }

    expect(summary({ dryRun: true, changedFiles: [staleFile, counted] })).toContain('  2 modified · +5 −1')
  })

  it('says a dry run wrote nothing', () => {
    expect(summary({ dryRun: true })).toContain('  Nothing was written. Run `kubb generate` to write the files.')
  })
})
