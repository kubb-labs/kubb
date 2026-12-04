import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Override } from './definePlugin.ts'
import { Diagnostics } from './diagnostics.ts'
import { assertPluginOptions, normalizePluginOptions } from './pluginOptions.ts'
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
})

describe('assertPluginOptions', () => {
  const check = (variants: unknown) => diagnosticOf(() => assertPluginOptions({ options: { variants } as never, pluginName: 'plugin-a' }))

  it.each([
    ["a `type: 'variant'` filter", { type: 'variant', pattern: 'error', variants: { mock: {} } }, "uses `type: 'variant'`"],
    ['a variant named `default`', { type: 'tag', pattern: 'pet', variants: { default: {} } }, 'names a variant `default`'],
  ])('rejects %s', (_title, entry, message) => {
    expect(check([entry])).toMatchObject({ code: Diagnostics.code.invalidPluginOptions, plugin: 'plugin-a', message: expect.stringContaining(message) })
  })
})

describe('Override', () => {
  it('cannot set `override` or `variants`', () => {
    expectTypeOf<Override<{ status: number; override: Array<unknown>; variants: Array<unknown> }>['options']>().toEqualTypeOf<{ status?: number }>()
  })
})
