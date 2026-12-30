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

  it('leaves a path alone that only holds the root as a part of a longer name', () => {
    const pattern = createRootPattern({ root: '/proj/app', pathApi: path.posix })

    expect('/proj/application/x /home/proj/app /proj/app. /proj/app.bak'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      '/proj/application/x /home/proj/app .. /proj/app.bak',
    )
  })

  it('returns no pattern for a filesystem root, which would match every separator', () => {
    expect(createRootPattern({ root: '/', pathApi: path.posix })).toBeUndefined()
  })
})
