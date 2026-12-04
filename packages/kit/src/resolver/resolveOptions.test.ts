import { ast } from '@kubb/ast'
import { type Variants, withContext } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { slot } from '../registry.ts'
import { resolveOptions, resolveVariants } from './resolveOptions.ts'
import { Resolver } from './resolver.ts'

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

  it('matches a global RegExp on every call', () => {
    const exclude = [{ type: 'tag', pattern: /pets/g }] as const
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

  it.each([
    { title: 'an operation', node: operation },
    { title: 'a schema', node: schema },
  ])('keeps $title for an empty include, as the visitor does', ({ node }) => {
    const options = fresh()

    expect(resolveOptions<Options>(node, { options, include: [] })).toBe(options)
  })

  it('does not reuse a result for other rule lists with the same options', () => {
    const options = fresh()

    expect(resolveOptions<Options>(operation, { options, exclude: [{ type: 'tag', pattern: 'pets' }] })).toBeNull()
    expect(resolveOptions<Options>(operation, { options, exclude: [{ type: 'tag', pattern: 'store' }] })).toBe(options)
    expect(resolveOptions<Options>(operation, { options, override: [{ type: 'tag', pattern: 'pets', options: { output: 'b' } }] })).toEqual({ output: 'b' })
  })

  it('does not reuse an include-filtered result for a call without include', () => {
    const options = fresh()
    const exclude = [{ type: 'schemaName' as const, pattern: '^Other$' }]

    expect(resolveOptions<Options>(schema, { options, exclude, include: [{ type: 'schemaName', pattern: 'Store' }] })).toBeNull()
    expect(resolveOptions<Options>(schema, { options, exclude })).toBe(options)
  })
})

describe('resolveVariants', () => {
  it('ignores variant entries when it filters an operation', () => {
    const options = fresh()

    expect(resolveOptions<Options>(operation, { options, exclude: [{ type: 'variant', pattern: '.' }], include: [{ type: 'variant', pattern: 'none' }] })).toBe(
      options,
    )
  })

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
    const resolved = resolveVariants<Options>(operation, ['default', 'suspense', 'infinite'], context)

    expect([...resolved.keys()]).toEqual(['default', 'infinite'])
    expect(resolved.get('default')).toBe(options)
    expect(resolved.get('infinite')).toEqual({ output: 'b' })
    expect(resolved.get('infinite')).toBe(resolveVariants<Options>(operation, ['infinite'], context).get('infinite'))
  })

  it('adds the variants of the entries that match the node, first entry first', () => {
    const options = fresh()
    const variants: Array<Variants<Options>> = [
      { type: 'schemaName', pattern: 'Pet', variants: { input: { options: { output: 'schema' } } } },
      { type: 'tag', pattern: 'pets', variants: { error: { options: { output: 'b' } }, slow: {} } },
      { type: 'operationId', pattern: 'listPets', variants: { error: { options: { output: 'c' } } } },
    ]

    expect([...resolveVariants<Options>(operation, ['default'], { options, variants })]).toEqual([
      ['default', options],
      ['error', { output: 'b' }],
      ['slow', options],
    ])
    expect([...resolveVariants<Options>(schema, [], { options, variants })]).toEqual([['input', { output: 'schema' }]])
  })
})

describe('resolveOptions with a variant', () => {
  it('resolves the node rules, then the variant rules and the variants option', () => {
    const options = fresh()
    const context = {
      options,
      exclude: [{ type: 'variant', pattern: 'hidden' } as const],
      override: [{ type: 'tag', pattern: 'pets', options: { output: 'tag' } } as const],
      variants: [{ type: 'tag', pattern: 'pets', variants: { mock: { options: { output: 'mock' } } } } as const],
    }

    expect(resolveOptions<Options>(operation, { ...context, variant: 'default' })).toEqual({ output: 'tag' })
    expect(resolveOptions<Options>(operation, { ...context, variant: 'mock' })).toEqual({ output: 'mock' })
    expect(resolveOptions<Options>(operation, { ...context, variant: 'hidden' })).toBeNull()
    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [{ type: 'tag', pattern: 'pets' }], variant: 'default' })).toBeNull()
  })

  const declaredVariants = (_node: unknown, options: Options) => (options.output === 'a' ? ['suspense'] : [])

  it.each([
    { title: 'default', variant: 'default', expected: { output: 'a' } },
    { title: 'a name the templates declare', variant: 'suspense', expected: { output: 'a' } },
    { title: 'a name a matching variants entry adds', variant: 'mock', expected: { output: 'mock' } },
    { title: 'a name nothing declares', variant: 'unknown', expected: null },
    { title: 'a name only an entry for other nodes adds', variant: 'input', expected: null },
  ])('resolves $title', ({ variant, expected }) => {
    const variants: Array<Variants<Options>> = [
      { type: 'tag', pattern: 'pets', variants: { mock: { options: { output: 'mock' } } } },
      { type: 'tag', pattern: 'store', variants: { input: {} } },
    ]

    expect(resolveOptions<Options>(operation, { options: fresh(), variants, declaredVariants, variant })).toEqual(expected)
  })

  it('leaves out a declared name whose function returns false for the node options', () => {
    const override = [{ type: 'tag', pattern: 'pets', options: { output: 'b' } } as const]

    expect(resolveOptions<Options>(operation, { options: fresh(), override, declaredVariants, variant: 'suspense' })).toBeNull()
  })
})

describe('Resolver default.options', () => {
  const templates = [
    { kind: 'Operation', variants: { suspense: () => true, hidden: () => false } },
    { kind: 'Schema', variants: { input: () => true } },
  ]
  const memo = new Map<string, unknown>([[slot.templates('plugin-a'), templates]])

  it.each([
    { variant: 'suspense', kept: true },
    { variant: 'hidden', kept: false },
    { variant: 'input', kept: false },
    { variant: 'unknown', kept: false },
  ])('reads the variants the plugin templates declare for the node: $variant', ({ variant, kept }) => {
    const options = fresh()
    const resolved = withContext({ memo } as never, () => new Resolver({ pluginName: 'plugin-a' }).default.options<Options>(operation, { options, variant }))

    expect(resolved).toBe(kept ? options : null)
  })

  it('passes every name when the plugin has registered no templates, since it cannot tell', () => {
    const options = fresh()
    const empty = new Map<string, unknown>()
    const resolved = withContext({ memo: empty } as never, () =>
      new Resolver({ pluginName: 'plugin-a' }).default.options<Options>(operation, { options, variant: 'suspense' }),
    )

    expect(resolved).toBe(options)
    expect(new Resolver({ pluginName: 'plugin-a' }).default.options<Options>(operation, { options, variant: 'suspense' })).toBe(options)
  })
})
