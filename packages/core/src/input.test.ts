import { ast, defineMacro, type InputNode } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { Diagnostics } from './diagnostics.ts'
import { getInputKind, inputToAdapterSource, parseAdapterSource } from './input.ts'
import { createMockedAdapter } from './mocks.ts'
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

  it('reads the document and sources from the parse result, not from the last-parse getters', async () => {
    const input = ast.factory.createInput()
    const adapter = {
      ...createMockedAdapter({ parse: async () => ({ node: input, document: 'own', sources: ['/own.yaml'] }) }),
      sources: ['/stale.yaml'],
    }

    await expect(parseAdapterSource({ adapter, source })).resolves.toStrictEqual({ node: input, document: 'own', sources: ['/own.yaml'] })
  })

  it('falls back to the getters right after parse for an adapter that returns a bare node', async () => {
    const input = ast.factory.createInput()
    const sources: Array<string> = []
    const parse = async () => {
      sources.push('/spec.yaml')
      return input
    }
    const adapter = { ...createMockedAdapter({ parse }), sources }

    await expect(parseAdapterSource({ adapter, source })).resolves.toStrictEqual({ node: input, document: null, sources: ['/spec.yaml'] })
  })

  it.each([
    ['a parse result', (node: InputNode) => ({ node, document: null, sources: [] })],
    ['a bare node', (node: InputNode) => node],
  ])('runs the adapter macros in order on %s', async (_name, toResult) => {
    const input = ast.factory.createInput({ operations: [ast.factory.createOperation({ operationId: 'getPet', method: 'GET', path: '/pet' })] })
    const append = (suffix: string) => defineMacro({ name: suffix, operation: (node) => ({ ...node, operationId: `${node.operationId}${suffix}` }) })
    const adapter = { ...createMockedAdapter({ parse: async () => toResult(input) }), macros: [append('A'), append('B')] }

    const { node } = await parseAdapterSource({ adapter, source })

    expect(node.operations[0]?.operationId).toBe('getPetAB')
    expect(input.operations[0]?.operationId).toBe('getPet')
  })

  it('reports a macro that throws as a failure of the adapter', async () => {
    const macro = defineMacro({
      name: 'broken',
      input() {
        throw new Error('broken macro')
      },
    })
    const adapter = { ...createMockedAdapter(), macros: [macro] }

    await expect(parseAdapterSource({ adapter, source })).rejects.toMatchObject({
      diagnostic: { code: Diagnostics.code.adapterFailed, message: 'adapter "oas" crashed: broken macro' },
    })
  })
})
