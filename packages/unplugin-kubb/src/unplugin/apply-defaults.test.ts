import { adapterOas } from '@kubb/adapter-oas'
import { DEFAULT_ADAPTER } from '@kubb/core/internal'
import { describe, expect, test } from 'vitest'
import { applyDefaults } from './apply-defaults.ts'

describe('applyDefaults', () => {
  test('applies the adapter the config editor names as the default', () => {
    expect(DEFAULT_ADAPTER).toBe('@kubb/adapter-oas')
    expect(applyDefaults({ input: { path: './petstore.yaml' }, output: { path: './gen' } }).adapter?.name).toBe(adapterOas().name)
  })

  test('keeps the output settings a config sets', () => {
    expect(applyDefaults({ input: { path: './petstore.yaml' }, output: { path: './gen', format: 'auto' } }).output).toStrictEqual({
      barrel: false,
      format: 'auto',
      lint: false,
      path: './gen',
    })
  })
})
