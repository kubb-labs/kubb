import { Diagnostics } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { assertPluginOption, assertValidConfig } from './asserts.ts'

describe('assertValidConfig', () => {
  it('accepts a config with an output path and known tools', () => {
    expect(() => assertValidConfig({ output: { path: 'src/gen', format: 'auto', lint: false } })).not.toThrow()
  })

  it.each([
    ['a missing output path', { path: '' }, '`output.path` is required: set it to the folder to generate into.'],
    ['an unknown formatter', { path: 'src/gen', format: 'gofmt' }, '`output.format` is "gofmt", which is not a known tool.'],
  ])('throws KUBB_INVALID_CONFIG for %s', (_name, output, message) => {
    expect(() => assertValidConfig({ output } as Parameters<typeof assertValidConfig>[0])).toThrow(
      expect.objectContaining({
        diagnostic: expect.objectContaining({ code: Diagnostics.code.invalidConfig, message: expect.stringContaining(message) }),
      }),
    )
  })
})

describe('assertPluginOption', () => {
  it('throws KUBB_INVALID_PLUGIN_OPTIONS for a value outside the allowed list', () => {
    expect(() => assertPluginOption({ plugin: 'plugin-ts', option: 'syntaxType', value: 'bogus', allowed: ['type', 'interface'] })).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.invalidPluginOptions }) }),
    )
  })
})
