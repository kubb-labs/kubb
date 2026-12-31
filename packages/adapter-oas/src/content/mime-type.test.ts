import { describe, expect, it } from 'vitest'
import { isJsonMimeType } from './mime-type.ts'

describe('isJsonMimeType', () => {
  it('matches a JSON media type regardless of case', () => {
    expect(isJsonMimeType('application/JSON')).toBe(true)
    expect(isJsonMimeType('text/plain')).toBe(false)
  })
})
