import { describe, expect, it } from 'vitest'
import { type Config, Diagnostics } from '@kubb/core'
import type { GenerationResult } from './result.ts'
import { buildReport } from './report.ts'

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
    duration: 12,
  }

  it('normalizes plugin, issue, and timing data, with the slowest timing first', () => {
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
  })

  it('lists the changed files relative to the root, sorted by path', () => {
    const report = buildReport({
      ...result,
      changedFiles: [
        { path: '/tmp/src/gen/tag.ts', status: 'added' },
        { path: '/tmp/src/gen/pet.ts', status: 'modified' },
      ],
    })

    expect(report.files?.map((file) => file.path)).toStrictEqual(['src/gen/pet.ts', 'src/gen/tag.ts'])
  })

  it('carries the versions the host read, and leaves them out otherwise', () => {
    const versions = { kubb: '5.31.0', packages: { '@kubb/plugin-ts': '5.31.0' } }

    expect(buildReport({ ...result, versions }).versions).toStrictEqual(versions)
    expect('versions' in buildReport(result)).toBe(false)
  })
})
