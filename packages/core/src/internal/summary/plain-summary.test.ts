import { describe, expect, it } from 'vitest'
import { type Config, type Diagnostic, Diagnostics } from '../../index.ts'
import type { GenerationResult } from '../generation/generation-result.ts'
import { PLAIN_MAX_DIAGNOSTICS, PLAIN_MAX_FILES, formatPlainSummary } from './plain-summary.ts'

const config = { name: '', root: process.cwd(), output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config

function result(overrides: Partial<GenerationResult>): GenerationResult {
  return { config, diagnostics: [], filesCreated: 0, status: 'success', duration: 12, ...overrides }
}

describe('formatPlainSummary', () => {
  it('lists the changed files under a headline with their number', () => {
    const lines = formatPlainSummary(
      result({
        filesCreated: 3,
        changedFiles: [
          { path: 'src/gen/pet.ts', status: 'modified' },
          { path: 'src/gen/tag.ts', status: 'added' },
        ],
      }),
    )

    expect(lines[0]).toMatch(/^✓ kubb generate · 2 files changed · \d/)
    expect(lines).toContain('output: ./src/gen')
    expect(lines).toContain('modified  src/gen/pet.ts')
    expect(lines).toContain('added     src/gen/tag.ts')
  })

  it('starts the report of a run with warnings and no changes with its headline', () => {
    const diagnostics: Array<Diagnostic> = [{ code: 'KUBB_UNSUPPORTED_FORMAT', severity: 'warning', message: 'unknown format' }]

    expect(formatPlainSummary(result({ diagnostics, changedFiles: [] }))[0]).toMatch(/^✓ kubb generate · no changes · 1 warning · /)
  })

  it('prints each problem with its position, cause, fix, and docs link, then the next step', () => {
    const problem: Diagnostic = {
      code: 'KUBB_REF_NOT_FOUND',
      severity: 'error',
      message: 'Could not find a definition for #/components/schemas/Pet.',
      location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
    }
    const text = formatPlainSummary(
      result({ status: 'failed', diagnostics: [problem], diagnosticPositions: new Map([[problem, { file: 'openapi.yaml', line: 6, column: 31 }]]) }),
    ).join('\n')

    expect(text).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(text).toContain('error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.')
    expect(text).toContain('  at: openapi.yaml:6:31')
    expect(text).toContain(`  docs: ${Diagnostics.docsUrl('KUBB_REF_NOT_FOUND')}`)
    expect(text).toContain('next: fix the errors above, then run `kubb generate` again')
  })

  it(`lists at most ${PLAIN_MAX_FILES} files and counts the rest`, () => {
    const changedFiles = Array.from({ length: PLAIN_MAX_FILES + 5 }, (_, index) => ({
      path: `src/gen/file${String(index).padStart(3, '0')}.ts`,
      status: 'added' as const,
    }))
    const lines = formatPlainSummary(result({ changedFiles }))

    expect(lines.filter((line) => line.startsWith('added'))).toHaveLength(PLAIN_MAX_FILES)
    expect(lines).toContain('and 5 more')
  })

  it(`prints errors before warnings, at most ${PLAIN_MAX_DIAGNOSTICS}, and counts the rest`, () => {
    const problem = (severity: 'error' | 'warning', index: number): Diagnostic => ({ code: 'KUBB_PLUGIN_FAILED', severity, message: `${severity} ${index}` })
    const diagnostics = [
      ...Array.from({ length: PLAIN_MAX_DIAGNOSTICS }, (_, index) => problem('warning', index)),
      ...Array.from({ length: 3 }, (_, index) => problem('error', index)),
    ]
    const lines = formatPlainSummary(result({ status: 'failed', diagnostics }))
    const printed = lines.filter((line) => /^(error|warning) /.test(line))

    expect(printed).toHaveLength(PLAIN_MAX_DIAGNOSTICS)
    expect(printed.slice(0, 3).every((line) => line.startsWith('error '))).toBe(true)
    expect(lines).toContain('and 3 more problems')
  })

  it('prints the Kubb and extension versions after the output', () => {
    const lines = formatPlainSummary(result({ versions: { kubb: '5.31.0', packages: { '@kubb/plugin-ts': '5.31.0' } } }))

    expect(lines[2]).toBe('versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0')
  })

  it.each([true, false])('lists the plugin timings, slowest first, only when verbose (verbose: %s)', (verbose) => {
    const diagnostics = [Diagnostics.performance({ plugin: 'plugin-ts', duration: 12 }), Diagnostics.performance({ plugin: 'plugin-zod', duration: 88 })]
    const lines = formatPlainSummary(result({ diagnostics }), { verbose })

    expect(lines.includes('timings: plugin-zod 88ms, plugin-ts 12ms')).toBe(verbose)
  })
})
