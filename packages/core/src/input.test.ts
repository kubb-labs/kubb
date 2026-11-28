import { describe, expect, it } from 'vitest'
import { Diagnostics } from './diagnostics.ts'
import { ast } from '@kubb/ast'
import { getInputKind, inputToAdapterSource, parseAdapterSource } from './input.ts'
import type { Adapter } from './createAdapter.ts'
import type { Config } from './types.ts'

function createConfig(input: Config['input'], root = '/project'): Config {
  return { root, input } as unknown as Config
}

/** The diagnostic code `fn` throws with, or `undefined` when it returns or throws something else. */
function diagnosticCode(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    return Diagnostics.isError(error) ? error.diagnostic.code : undefined
  }
  return undefined
}

describe('getInputKind', () => {
  it.each([
    ['a relative path', './petStore.yaml', 'file'],
    ['an http(s) address', 'https://example.com/openapi.json', 'url'],
    ['a git repository', 'git+https://github.com/org/api.git#main:openapi.yaml', 'git'],
    ['inline JSON content', '{ "openapi": "3.1.0" }', 'inline'],
    ['multi-line YAML content', 'openapi: 3.1.0\ninfo:\n  title: Pets', 'inline'],
    ['a single-line YAML document marker', 'swagger: "2.0"', 'inline'],
    ['a parsed spec', { openapi: '3.1.0' }, 'object'],
  ])('returns %s as %s', (_name, input, expected) => {
    expect(getInputKind(input)).toBe(expected)
  })
})

describe('inputToAdapterSource', () => {
  it('keeps a URL verbatim', () => {
    expect(inputToAdapterSource(createConfig('https://example.com/openapi.json'))).toStrictEqual({
      type: 'path',
      path: 'https://example.com/openapi.json',
    })
  })

  it.each([
    ['inline JSON content', '{ "openapi": "3.1.0" }'],
    ['a parsed spec that happens to carry a path property', { openapi: '3.1.0', path: './petStore.yaml' }],
  ])('passes %s as data', (_name, data) => {
    expect(inputToAdapterSource(createConfig(data))).toStrictEqual({ type: 'data', data, root: '/project' })
  })

  it.each([['missing', undefined]])('throws a required diagnostic when input is %s', (_name, input) => {
    expect(diagnosticCode(() => inputToAdapterSource(createConfig(input)))).toBe(Diagnostics.code.inputRequired)
  })

  it.each([
    ['a v4 data wrapper', { data: { openapi: '3.1.0' } }],
    ['a v4 array of path wrappers', [{ path: './petStore.yaml' }]],
  ])('throws a legacy diagnostic for %s', (_name, input) => {
    expect(diagnosticCode(() => inputToAdapterSource(createConfig(input as Config['input'])))).toBe(Diagnostics.code.legacyInput)
  })
})

describe('parseAdapterSource', () => {
  const source = { type: 'data', data: '' } as const

  it('reads the document and sources from parseWithMeta, not from the last-parse getters', async () => {
    const input = ast.factory.createInput()
    const adapter = {
      document: 'stale',
      sources: ['/stale.yaml'],
      parse: async () => input,
      parseWithMeta: async () => ({ input, document: 'own', sources: ['/own.yaml'] }),
    } as unknown as Adapter

    await expect(parseAdapterSource({ adapter, source })).resolves.toStrictEqual({ input, document: 'own', sources: ['/own.yaml'] })
  })

  it('falls back to the getters right after parse for an adapter without parseWithMeta', async () => {
    const input = ast.factory.createInput()
    const adapter = { document: null, sources: [] as Array<string>, parse: async () => input } as unknown as Adapter & { sources: Array<string> }
    adapter.parse = async () => {
      adapter.sources = ['/spec.yaml']
      return input
    }

    await expect(parseAdapterSource({ adapter, source })).resolves.toStrictEqual({ input, document: null, sources: ['/spec.yaml'] })
  })
})
