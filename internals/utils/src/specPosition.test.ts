import { describe, expect, it } from 'vitest'
import { getInputPath } from './specPosition.ts'

describe('getInputPath', () => {
  it('returns the input of a config that names a file or URL', () => {
    expect(getInputPath({ input: './openapi.yaml' })).toBe('./openapi.yaml')
  })

  it('returns nothing for a parsed spec that has a field named path', () => {
    expect(getInputPath({ input: { document: true, path: './other.yaml' } })).toBeUndefined()
  })
})
