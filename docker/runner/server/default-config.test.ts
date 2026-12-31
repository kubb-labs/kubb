import { describe, expect, it } from 'vitest'
import config from '../data/kubb.config.ts'

describe('default runner config', () => {
  it('loads no plugin', () => {
    expect(config.plugins).toStrictEqual([])
  })
})
