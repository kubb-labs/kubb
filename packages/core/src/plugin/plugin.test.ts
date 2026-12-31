import { describe, expect, it } from 'vitest'
import { normalizeOutput } from './plugin.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import { normalizePluginOptions } from './resolve-plugins.ts'

describe('normalizeOutput', () => {
  // Mode is inferred from the path extension unless set, and a group always means a directory.
  it.each<[string, { output: { path: string; mode?: 'directory' | 'file' }; group?: { type: 'tag' } }, { path: string; mode: 'directory' | 'file' }]>([
    ['a nested extensionless path', { output: { path: 'ts/models' } }, { path: 'ts/models', mode: 'directory' }],
    ['a path with an extension', { output: { path: 'models.ts' } }, { path: 'models.ts', mode: 'file' }],
    [
      'a group with directory mode over a path that looks like a file',
      { output: { path: 'clients.v2', mode: 'directory' }, group: { type: 'tag' } },
      { path: 'clients.v2', mode: 'directory' },
    ],
  ])('returns %j for %s', (_name, options, expected) => {
    expect(normalizeOutput({ ...options, pluginName: 'plugin-ts' })).toStrictEqual(expected)
  })

  it('throws KUBB_INVALID_PLUGIN_OPTIONS for a path that infers file mode paired with a group', () => {
    let thrown: unknown
    try {
      normalizeOutput({ output: { path: 'clients.v2' }, group: { type: 'tag' }, pluginName: 'plugin-ts' })
    } catch (error) {
      thrown = error
    }

    expect(Diagnostics.isError(thrown)).toBe(true)
    expect(thrown).toMatchObject({ diagnostic: { code: 'KUBB_INVALID_PLUGIN_OPTIONS' }, message: expect.stringMatching(/output\.mode. to 'file'/) })
  })
})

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
