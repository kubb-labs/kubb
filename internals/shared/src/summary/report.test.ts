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

  it('lists the changed files relative to the root, sorted by path', () => {
    const report = buildReport({
      ...result,
      changedFiles: [
        { path: '/tmp/src/gen/tag.ts', status: 'added', additions: 1, deletions: 0 },
        { path: '/tmp/src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 },
      ],
    })

    expect(report.files?.map((file) => file.path)).toStrictEqual(['src/gen/pet.ts', 'src/gen/tag.ts'])
  })
})
