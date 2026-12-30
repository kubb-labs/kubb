import { ast, type Node } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { type ResolveOptionsContext, resolveOptions } from './resolveOptions.ts'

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

  it('matches a node of another kind on the fields it has', () => {
    const channel = { kind: 'Channel', tags: ['pets'] } as unknown as Node
    const options = (rules: Omit<ResolveOptionsContext<Options>, 'options'>) => resolveOptions<Options>(channel, { options: fresh(), ...rules })

    expect(options({ exclude: [{ type: 'tag', pattern: 'pets' }] })).toBeNull()
    expect(options({ exclude: [{ type: 'path', pattern: '.*' }] })).toStrictEqual({ output: 'a' })
    expect(options({ include: [{ type: 'tag', pattern: 'pets' }] })).toStrictEqual({ output: 'a' })
    expect(options({ include: [{ type: 'method', pattern: '.*' }] })).toBeNull()
    expect(options({ override: [{ type: 'tag', pattern: 'pets', options: { output: 'b' } }] })).toStrictEqual({ output: 'b' })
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
})
