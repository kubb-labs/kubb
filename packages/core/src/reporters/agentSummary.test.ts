import { describe, expect, it } from 'vitest'
import type { GenerationResult } from '../createReporter.ts'
import type { Diagnostic } from '../diagnostics.ts'
import type { Config } from '../types.ts'
import { AGENT_MAX_DIAGNOSTICS, AGENT_MAX_FILES, formatAgentSummary } from './agentSummary.ts'

const config = { name: '', root: process.cwd(), output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config

function result(overrides: Partial<GenerationResult>): GenerationResult {
  return { config, diagnostics: [], filesCreated: 0, status: 'success', hrStart: process.hrtime(), ...overrides }
}

describe('formatAgentSummary', () => {
  it('lists the changed files under a headline with the counts', () => {
    const lines = formatAgentSummary(
      result({
        filesCreated: 3,
        fileChanges: { added: 1, modified: 1, deleted: 0, linesAdded: 4, linesRemoved: 1 },
        changedFiles: [
          { path: 'src/gen/pet.ts', status: 'modified', linesAdded: 3, linesRemoved: 1 },
          { path: 'src/gen/tag.ts', status: 'added', linesAdded: 1, linesRemoved: 0 },
        ],
      }),
    )

    expect(lines[0]).toMatch(/^✓ kubb generate · 2 files changed · \+4 -1 · /)
    expect(lines).toContain('output: ./src/gen')
    expect(lines).toContain('modified  src/gen/pet.ts  +3 -1')
    expect(lines).toContain('added     src/gen/tag.ts  +1 -0')
  })

  it.each([
    {
      name: 'a dry run',
      overrides: { dryRun: true, changedFiles: [{ path: 'a.ts', status: 'added' as const, linesAdded: 1, linesRemoved: 0 }] },
      headline: /^◇ kubb generate --dry-run · 1 file would change · /,
    },
    { name: 'a run without changes', overrides: { changedFiles: [] }, headline: /^✓ kubb generate · no changes · / },
    { name: 'a run without counted changes', overrides: { filesCreated: 4 }, headline: /^✓ kubb generate · 4 files · / },
    { name: 'an up-to-date check', overrides: { check: { changed: false, files: [] }, dryRun: true }, headline: /^✓ kubb generate --check: up to date · / },
    {
      name: 'a run with warnings',
      overrides: { diagnostics: [{ code: 'KUBB_UNSUPPORTED_FORMAT', severity: 'warning' as const, message: 'unknown format' }], changedFiles: [] },
      headline: /^✓ kubb generate · no changes · 1 warning · /,
    },
  ])('starts the report of $name with its headline', ({ overrides, headline }) => {
    expect(formatAgentSummary(result(overrides as Partial<GenerationResult>))[0]).toMatch(headline)
  })

  it('prints each problem with its position, cause, fix, and docs link, then the next step', () => {
    const problem: Diagnostic = {
      code: 'KUBB_REF_NOT_FOUND',
      severity: 'error',
      message: 'Could not find a definition for #/components/schemas/Pet.',
      location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
    }
    const text = formatAgentSummary(
      result({ status: 'failed', diagnostics: [problem], diagnosticPositions: new Map([[problem, { file: 'openapi.yaml', line: 6, column: 31 }]]) }),
    ).join('\n')

    expect(text).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(text).toContain('error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.')
    expect(text).toContain('  at: openapi.yaml:6:31')
    expect(text).toContain('  docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found')
    expect(text).toContain('next: fix the errors above, then run `kubb generate` again')
  })

  it('reports a check that found stale files with the command that updates them', () => {
    const lines = formatAgentSummary(
      result({ check: { changed: true, files: [{ path: 'src/gen/pet.ts', status: 'modified', linesAdded: 1, linesRemoved: 1 }] } }),
    )

    expect(lines[0]).toMatch(/^✗ kubb generate --check: 1 file out of date · /)
    expect(lines).toContain('modified  src/gen/pet.ts  +1 -1')
    expect(lines.at(-1)).toBe('next: run `kubb generate` to update them, or `kubb generate --diff` to see the changes')
  })

  it(`lists at most ${AGENT_MAX_FILES} files and counts the rest`, () => {
    const changedFiles = Array.from({ length: AGENT_MAX_FILES + 5 }, (_, index) => ({
      path: `src/gen/file${String(index).padStart(3, '0')}.ts`,
      status: 'added' as const,
      linesAdded: 1,
      linesRemoved: 0,
    }))
    const lines = formatAgentSummary(result({ changedFiles }))

    expect(lines.filter((line) => line.startsWith('added'))).toHaveLength(AGENT_MAX_FILES)
    expect(lines).toContain('and 5 more')
  })

  it(`prints errors before warnings, at most ${AGENT_MAX_DIAGNOSTICS}, and counts the rest`, () => {
    const problem = (severity: 'error' | 'warning', index: number): Diagnostic => ({ code: 'KUBB_PLUGIN_FAILED', severity, message: `${severity} ${index}` })
    const diagnostics = [
      ...Array.from({ length: AGENT_MAX_DIAGNOSTICS }, (_, index) => problem('warning', index)),
      ...Array.from({ length: 3 }, (_, index) => problem('error', index)),
    ]
    const lines = formatAgentSummary(result({ status: 'failed', diagnostics }))
    const printed = lines.filter((line) => /^(error|warning) /.test(line))

    expect(printed).toHaveLength(AGENT_MAX_DIAGNOSTICS)
    expect(printed.slice(0, 3).every((line) => line.startsWith('error '))).toBe(true)
    expect(lines).toContain('and 3 more problems')
  })

  it('prints the Kubb and extension versions after the output', () => {
    const lines = formatAgentSummary(result({ versions: { kubb: '5.31.0', packages: { '@kubb/plugin-ts': '5.31.0' } } }))

    expect(lines[2]).toBe('versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0')
  })

  it('prints the hunks of a --diff patch under their file, without the header lines', () => {
    const patch = ['Index: src/gen/pet.ts', '===', '--- src/gen/pet.ts', '+++ src/gen/pet.ts', '@@ -1 +1 @@', '-a', '+b'].join('\n')
    const lines = formatAgentSummary(
      result({ check: { changed: true, files: [{ path: 'src/gen/pet.ts', status: 'modified', linesAdded: 1, linesRemoved: 1, patch }] } }),
    )

    const row = lines.indexOf('modified  src/gen/pet.ts  +1 -1')
    expect(lines.slice(row + 1, row + 4)).toStrictEqual(['  @@ -1 +1 @@', '  -a', '  +b'])
    expect(lines.some((line) => line.includes('+++'))).toBe(false)
  })

  it('ends an up-to-date check without a next step', () => {
    const lines = formatAgentSummary(result({ check: { changed: false, files: [] }, dryRun: true }))

    expect(lines.some((line) => line.startsWith('next:'))).toBe(false)
  })

  it.each([
    ['missing', 'note: no readable kubb-lock.json, so files the formatter or linter changed show as out of date'],
    ['disabled', 'note: --no-lockfile is set, so files the formatter or linter changed show as out of date'],
  ] as const)('says why formatted files are out of date when the lockfile is %s, above the next step', (lockfile, note) => {
    const lines = formatAgentSummary(
      result({ check: { changed: true, lockfile, files: [{ path: 'src/gen/pet.ts', status: 'modified', linesAdded: 1, linesRemoved: 1 }] } }),
    )

    expect(lines.slice(-2)).toStrictEqual([note, 'next: run `kubb generate` to update them, or `kubb generate --diff` to see the changes'])
  })
})
