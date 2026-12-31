import { describe, expect, it } from 'vitest'
import { isDiscriminator } from './schema-checks.ts'

describe('isDiscriminator', () => {
  it('returns false for a Swagger 2 string-form discriminator', () => {
    expect(isDiscriminator({ discriminator: 'type' })).toBe(false)
  })
})
