import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Override } from './definePlugin.ts'
import { Diagnostics } from './diagnostics.ts'
import { assertPluginEntry, assertPluginOptions, normalizePluginOptions } from './pluginOptions.ts'
import type { Plugin } from './definePlugin.ts'

type RawOptions = Plugin['options']

function diagnosticOf(fn: () => unknown) {
  try {
    fn()
  } catch (error) {
    return Diagnostics.isError(error) ? error.diagnostic : error
  }
  return undefined
}

describe('normalizePluginOptions', () => {
  it('fills in the defaults and the output mode', () => {
    expect(normalizePluginOptions(undefined, 'plugin-a')).toEqual({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })
    expect(normalizePluginOptions({ output: { path: 'types.ts' } } as RawOptions, 'plugin-a').output).toStrictEqual({ path: 'types.ts', mode: 'file' })
  })

  it('reports an `override` entry that is not an object as invalid options, not a TypeError', () => {
    expect(diagnosticOf(() => normalizePluginOptions({ override: [null] } as RawOptions, 'plugin-a'))).toMatchObject({
      code: Diagnostics.code.invalidPluginOptions,
      message: 'Plugin "plugin-a" has an `override` entry null that is not a filter object.',
    })
  })

  it('gives the `output` of a variant a mode', () => {
    const options = normalizePluginOptions(
      { variants: [{ type: 'tag', pattern: 'pet', variants: { error: { options: { output: { path: 'errors' } } } } }] } as RawOptions,
      'plugin-a',
    )

    expect(options.variants?.[0]?.variants['error']?.options).toStrictEqual({ output: { path: 'errors', mode: 'directory' } })
  })

  it('checks the `output` of a variant against the plugin `group`', () => {
    const raw = { group: { type: 'tag' }, variants: [{ type: 'tag', pattern: 'pet', variants: { error: { options: { output: { path: 'error.ts' } } } } }] }

    expect(diagnosticOf(() => normalizePluginOptions(raw as RawOptions, 'plugin-a'))).toMatchObject({
      code: Diagnostics.code.invalidPluginOptions,
      message: expect.stringContaining("resolves `output.mode` to 'file' but also configures a `group` option"),
    })
  })

  it('lets a variant drop the plugin `group` for a single-file output', () => {
    const raw = {
      group: { type: 'tag' },
      variants: [{ type: 'tag', pattern: 'pet', variants: { error: { options: { group: null, output: { path: 'error.ts' } } } } }],
    }

    expect(normalizePluginOptions(raw as RawOptions, 'plugin-a').variants?.[0]?.variants['error']?.options).toStrictEqual({
      group: null,
      output: { path: 'error.ts', mode: 'file' },
    })
  })

  it('leaves a variant without an `output` as it is', () => {
    const variant = { options: { status: 500 } }
    const options = normalizePluginOptions({ variants: [{ type: 'tag', pattern: 'pet', variants: { error: variant } }] } as RawOptions, 'plugin-a')

    expect(options.variants?.[0]?.variants['error']).toBe(variant)
  })
})

describe('assertPluginOptions', () => {
  const check = (variants: unknown) => diagnosticOf(() => assertPluginOptions({ options: { variants } as never, pluginName: 'plugin-a' }))

  it('accepts a valid `variants` entry', () => {
    expect(check([{ type: 'tag', pattern: 'pet', variants: { error: {} } }])).toBeUndefined()
  })

  it.each([
    ['an array as the variants', { type: 'tag', pattern: 'pet', variants: [{}] }, 'whose `variants` is not an object of variant objects.'],
    ['a variant that is null', { type: 'tag', pattern: 'pet', variants: { legacy: null } }, 'whose `variants` is not an object of variant objects.'],
    ["a `type: 'variant'` filter", { type: 'variant', pattern: 'error', variants: { mock: {} } }, "uses `type: 'variant'`"],
    ['a variant named `default`', { type: 'tag', pattern: 'pet', variants: { default: {} } }, 'names a variant `default`'],
    ['an invalid pattern', { type: 'tag', pattern: '(', variants: { error: {} } }, 'has an invalid `variants` pattern "("'],
  ])('rejects %s', (_title, entry, message) => {
    expect(check([entry])).toMatchObject({ code: Diagnostics.code.invalidPluginOptions, plugin: 'plugin-a', message: expect.stringContaining(message) })
  })
})

describe('assertPluginEntry', () => {
  it('accepts an object and names an uncalled factory', () => {
    expect(diagnosticOf(() => assertPluginEntry({ name: 'a' }, 0))).toBeUndefined()
    expect(diagnosticOf(() => assertPluginEntry(function pluginTs() {}, 2))).toMatchObject({
      message: 'plugins[2] is a function ("pluginTs"), not a plugin.',
      help: 'Call it: pluginTs()',
    })
  })
})

describe('Override', () => {
  it('cannot set `override` or `variants`', () => {
    expectTypeOf<Override<{ status: number; override: Array<unknown>; variants: Array<unknown> }>['options']>().toEqualTypeOf<{ status?: number }>()
  })
})
