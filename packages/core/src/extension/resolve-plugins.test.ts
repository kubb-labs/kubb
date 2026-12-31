import { describe, expect, it } from 'vitest'
import { normalizePluginOptions } from './resolve-plugins.ts'

describe('normalizePluginOptions', () => {
  it('keeps the default of an option set to undefined', () => {
    const options = normalizePluginOptions({ output: undefined, exclude: undefined, include: undefined, override: undefined }, 'plugin-test')

    expect(options).toMatchObject({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })
  })

  it('gives the output of an override the group of the plugin, unless the override sets its own', () => {
    const group = { type: 'tag' } as const
    const options = normalizePluginOptions(
      {
        output: { path: 'types' },
        group,
        override: [
          { type: 'tag', pattern: 'pet', options: { output: { path: 'pets' } } },
          { type: 'tag', pattern: 'store', options: { output: { path: 'store.ts' }, group: undefined } },
        ],
      },
      'plugin-test',
    )

    expect(options.override.map((entry) => (entry.options as { output: { mode: string } }).output.mode)).toStrictEqual(['directory', 'file'])
  })
})
