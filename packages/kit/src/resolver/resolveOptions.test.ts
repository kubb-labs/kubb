import { ast } from '@kubb/ast'
import type { Variants } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { resolveOptions, resolveVariants } from './resolveOptions.ts'

type Options = { output: string }

const operation = ast.factory.createOperation({
  operationId: 'listPets',
  method: 'GET',
  path: '/pets',
  tags: ['pets'],
  extensions: { 'x-internal': false },
  requestBody: { content: [ast.factory.createContent({ contentType: 'application/json' })] },
})
const schema = ast.factory.createSchema({ type: 'object', name: 'Pet' })

// Results are cached per options object and node, so each call gets its own options object.
const fresh = (): Options => ({ output: 'a' })

describe('resolveOptions', () => {
  it.each([
    { title: 'tag', filter: { type: 'tag', pattern: '^pe' } },
    { title: 'lowercase method string', filter: { type: 'method', pattern: 'get' } },
    { title: 'extension value', filter: { type: 'extension', key: 'x-internal', value: false } },
  ] as const)('excludes an operation by $title', ({ filter }) => {
    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [filter] })).toBeNull()
  })

  it.each([
    { flag: 'global', pattern: /pets/g },
    { flag: 'sticky', pattern: /pets/y },
  ])('matches a $flag RegExp on every call', ({ pattern }) => {
    const exclude = [{ type: 'tag', pattern }] as const
    const other = ast.factory.createOperation({ operationId: 'b', method: 'GET', path: '/b', tags: ['pets'] })

    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [...exclude] })).toBeNull()
    expect(resolveOptions<Options>(other, { options: fresh(), exclude: [...exclude] })).toBeNull()
  })

  it('drops an operation outside include and merges the first matching override', () => {
    const override = [
      { type: 'tag', pattern: 'pets', options: { output: 'first' } },
      { type: 'path', pattern: 'pets', options: { output: 'second' } },
    ] as const

    expect(resolveOptions<Options>(operation, { options: fresh(), include: [{ type: 'tag', pattern: 'store' }] })).toBeNull()
    expect(resolveOptions<Options>(operation, { options: fresh(), include: [{ type: 'tag', pattern: 'pets' }], override: [...override] })).toStrictEqual({
      output: 'first',
    })
  })

  it('applies only schemaName filters to a schema', () => {
    const unnamed = ast.factory.createSchema({ type: 'string' })

    expect(resolveOptions<Options>(schema, { options: fresh(), exclude: [{ type: 'schemaName', pattern: '^Pet$' }] })).toBeNull()
    expect(resolveOptions<Options>(schema, { options: fresh(), include: [{ type: 'tag', pattern: 'store' }] })).toStrictEqual({ output: 'a' })
    expect(resolveOptions<Options>(schema, { options: fresh(), include: [{ type: 'schemaName', pattern: 'Store' }] })).toBeNull()
    expect(resolveOptions<Options>(unnamed, { options: fresh(), exclude: [{ type: 'schemaName', pattern: '.*' }] })).toStrictEqual({ output: 'a' })
    expect(resolveOptions<Options>(schema, { options: fresh(), override: [{ type: 'schemaName', pattern: 'Pet', options: { output: 'b' } }] })).toStrictEqual({
      output: 'b',
    })
  })

  it('returns one merged object per base options and override', () => {
    const options = fresh()
    const override = [{ type: 'tag', pattern: 'pets', options: { output: 'b' } }] as const
    const other = ast.factory.createOperation({ operationId: 'other', method: 'GET', path: '/other', tags: ['pets'] })

    const first = resolveOptions<Options>(operation, { options, override: [...override] })

    expect(resolveOptions<Options>(other, { options, override: [...override] })).toBe(first)
    expect(resolveOptions<Options>(schema, { options, override: [...override] })).toBe(options)
  })

  it('merges an override over options that are not an object', () => {
    const override = [{ type: 'tag', pattern: 'pets', options: { output: 'b' } }] as const

    expect(resolveOptions<Options | undefined>(operation, { options: undefined, override: [...override] })).toStrictEqual({ output: 'b' })
  })

  it('does not reuse an include-filtered result for a call without include', () => {
    const options = fresh()
    const exclude = [{ type: 'schemaName' as const, pattern: '^Other$' }]

    expect(resolveOptions<Options>(schema, { options, exclude, include: [{ type: 'schemaName', pattern: 'Store' }] })).toBeNull()
    expect(resolveOptions<Options>(schema, { options, exclude })).toBe(options)
  })

  it('ignores variant entries when it filters an operation', () => {
    const options = fresh()

    expect(resolveOptions<Options>(operation, { options, exclude: [{ type: 'variant', pattern: '.' }], include: [{ type: 'variant', pattern: 'none' }] })).toBe(
      options,
    )
  })
})

describe('resolveVariants', () => {
  it('applies only the variant entries to the named variants', () => {
    const options = fresh()
    const context = {
      options,
      exclude: [{ type: 'tag', pattern: 'pets' } as const, { type: 'variant', pattern: 'suspense' } as const],
      override: [
        { type: 'tag', pattern: 'pets', options: { output: 'tag' } } as const,
        { type: 'variant', pattern: 'infinite', options: { output: 'b' } } as const,
      ],
    }
    const resolved = resolveVariants<Options>({ node: operation, names: ['default', 'suspense', 'infinite'], context })

    expect([...resolved.keys()]).toEqual(['default', 'infinite'])
    expect(resolved.get('default')).toBe(options)
    expect(resolved.get('infinite')).toEqual({ output: 'b' })
    expect(resolved.get('infinite')).toBe(resolveVariants<Options>({ node: operation, names: ['infinite'], context }).get('infinite'))
  })

  it('adds the variants of the entries that match the node, first entry first', () => {
    const options = fresh()
    const variants: Array<Variants<Options>> = [
      { type: 'schemaName', pattern: 'Pet', name: 'input', options: { output: 'schema' } },
      { type: 'tag', pattern: 'pets', name: 'error', options: { output: 'b' } },
      { type: 'tag', pattern: 'pets', name: 'slow' },
      { type: 'operationId', pattern: 'listPets', name: 'error', options: { output: 'c' } },
    ]

    expect([...resolveVariants<Options>({ node: operation, names: ['default'], context: { options, variants } })]).toEqual([
      ['default', options],
      ['error', { output: 'b' }],
      ['slow', options],
    ])
    expect([...resolveVariants<Options>({ node: schema, names: [], context: { options, variants } })]).toEqual([['input', { output: 'schema' }]])
  })
  it('checks a file output against the group of each node', () => {
    type Grouped = { output: { path: string; mode: 'directory' | 'file' }; group: { type: 'tag' } | null }
    const options: Grouped = { output: { path: 'a', mode: 'directory' }, group: { type: 'tag' } }
    const variants: Array<Variants<Grouped>> = [{ type: 'tag', pattern: 'pets', name: 'single', options: { output: { path: 'single.ts', mode: 'file' } } }]
    const cleared: Grouped = { ...options, group: null }

    expect(() => resolveVariants<Grouped>({ node: operation, names: [], context: { options, variants } })).toThrow(`Variant "single" resolves`)
    expect(resolveVariants<Grouped>({ node: operation, names: [], context: { options: cleared, variants } }).get('single')).toEqual({
      output: { path: 'single.ts', mode: 'file' },
      group: null,
    })
  })
})

describe('resolveOptions with a variant', () => {
  it('resolves the node rules, then the variant rules and the variants option', () => {
    const options = fresh()
    const context = {
      options,
      exclude: [{ type: 'variant', pattern: 'hidden' } as const],
      override: [{ type: 'tag', pattern: 'pets', options: { output: 'tag' } } as const],
      variants: [{ type: 'tag', pattern: 'pets', name: 'mock', options: { output: 'mock' } } as const],
    }

    expect(resolveOptions<Options>(operation, { ...context, variant: 'default' })).toEqual({ output: 'tag' })
    expect(resolveOptions<Options>(operation, { ...context, variant: 'mock' })).toEqual({ output: 'mock' })
    expect(resolveOptions<Options>(operation, { ...context, variant: 'hidden' })).toBeNull()
    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [{ type: 'tag', pattern: 'pets' }], variant: 'default' })).toBeNull()
  })
})
