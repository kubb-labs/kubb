import { describe, expect, it } from 'vitest'
import config from '../data/kubb.config.ts'

describe('default runner config', () => {
  it('loads only the built-in barrel plugin', () => {
    expect(config.plugins?.map(({ name }) => name)).toStrictEqual(['plugin-barrel'])
  })
})
