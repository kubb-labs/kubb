import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createRootPattern } from './rootPattern.ts'

describe('createRootPattern', () => {
  it('matches a Windows root with either separator and in any letter case', () => {
    const pattern = createRootPattern({ root: 'C:\\proj\\app', pathApi: path.win32 })

    expect('C:\\proj\\app\\src c:/proj/app/gen C:\\proj\\application'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      'src gen C:\\proj\\application',
    )
  })

  it('returns no pattern for a filesystem root, which would match every separator', () => {
    expect(createRootPattern({ root: '/', pathApi: path.posix })).toBeUndefined()
  })
})
