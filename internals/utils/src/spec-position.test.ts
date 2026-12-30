import { describe, expect, it } from 'vitest'
import { getInputPath } from './spec-position.ts'

describe('getInputPath', () => {
  it('returns nothing for a parsed spec that has a field named path', () => {
    expect(getInputPath({ input: { document: true, path: './other.yaml' } })).toBeUndefined()
  })
})
