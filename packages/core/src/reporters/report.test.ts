import { describe, expect, it } from 'vitest'
import type { GenerationResult } from '../createReporter.ts'
import { Diagnostics } from '../diagnostics.ts'
import type { Config } from '../types.ts'
import { buildFailedReport, buildReport } from './report.ts'

describe('buildReport', () => {
  const result: GenerationResult = {
    config: { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}, {}] } as unknown as Config,
    diagnostics: [
      {
        code: 'KUBB_REF_NOT_FOUND',
        severity: 'error',
        message: 'missing Pet',
        help: 'add it',
        plugin: '@kubb/plugin-zod',
        location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
      },
      { code: 'KUBB_UNSUPPORTED_FORMAT', severity: 'warning', message: 'unknown format' },
      Diagnostics.performance({ plugin: '@kubb/plugin-ts', duration: 12 }),
      Diagnostics.performance({ plugin: '@kubb/plugin-zod', duration: 88 }),
    ],
    filesCreated: 3,
    filesUnchanged: 1,
    status: 'failed',
    hrStart: process.hrtime(),
  }

  it('normalizes plugin, issue, and timing data shared by every reporter, timings slowest first and problems only', () => {
    const report = buildReport(result)

    expect(report.name).toBe('petstore')
    expect(report.status).toBe('failed')
    expect(report.plugins).toStrictEqual({ passed: 1, failed: ['@kubb/plugin-zod'], total: 2 })
    expect(report.counts).toStrictEqual({ errors: 1, warnings: 1, infos: 0 })
    expect(report.filesCreated).toBe(3)
    expect(report.filesUnchanged).toBe(1)
    expect(report.output).toMatch(/src\/gen$/)
    expect(typeof report.durationMs).toBe('number')
    expect(report.timings).toStrictEqual([
      { plugin: '@kubb/plugin-zod', durationMs: 88 },
      { plugin: '@kubb/plugin-ts', durationMs: 12 },
    ])
    expect(report.diagnostics).toHaveLength(2)
    expect(report.diagnostics[0]).toMatchObject({ code: 'KUBB_REF_NOT_FOUND', plugin: '@kubb/plugin-zod', location: { pointer: '#/components/schemas/Pet' } })
    expect(report.diagnostics[0]?.docsUrl).toMatch(/\/diagnostics#kubb-ref-not-found$/)
  })

  it('lists the changed files relative to the root, sorted by path, and the position of a located problem', () => {
    const [problem] = result.diagnostics
    const report = buildReport({
      ...result,
      changedFiles: [
        { path: '/tmp/src/gen/tag.ts', status: 'added', linesAdded: 1, linesRemoved: 0 },
        { path: '/tmp/src/gen/pet.ts', status: 'modified', linesAdded: 2, linesRemoved: 1 },
      ],
      diagnosticPositions: new Map([[problem!, { file: 'openapi.yaml', line: 4, column: 7 }]]),
    })

    expect(report.files?.map((file) => file.path)).toStrictEqual(['src/gen/pet.ts', 'src/gen/tag.ts'])
    expect(report.diagnostics[0]?.position).toStrictEqual({ file: 'openapi.yaml', line: 4, column: 7 })
  })

  it('leaves out files under --check, which lists them in check.files', () => {
    const changed = { path: '/tmp/src/gen/pet.ts', status: 'modified' as const, linesAdded: 1, linesRemoved: 1 }
    const report = buildReport({ ...result, changedFiles: [changed], check: { changed: true, files: [{ ...changed, path: 'src/gen/pet.ts' }] } })

    expect('files' in report).toBe(false)
    expect(report.check?.files).toHaveLength(1)
  })

  it('carries the versions the host read, and leaves them out otherwise', () => {
    const versions = { kubb: '5.31.0', packages: { '@kubb/plugin-ts': '5.31.0' } }

    expect(buildReport({ ...result, versions }).versions).toStrictEqual(versions)
    expect('versions' in buildReport(result)).toBe(false)
  })
})

describe('buildFailedReport', () => {
  it('fills every Report field, so a json consumer reads the same shape as for a generated config', () => {
    const report = buildFailedReport({ code: 'KUBB_CONFIG_FAILED', severity: 'error', message: 'Config failed loading' })

    expect(report).toMatchObject({ status: 'failed', plugins: { passed: 0, failed: [], total: 0 }, counts: { errors: 1 }, timings: [] })
    expect(report.diagnostics).toMatchObject([{ code: 'KUBB_CONFIG_FAILED', message: 'Config failed loading' }])
  })
})
