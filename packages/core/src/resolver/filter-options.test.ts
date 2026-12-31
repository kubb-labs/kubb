import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { resolveOptions } from './filter-options.ts'

type Options = { output: string }

const operation = ast.factory.createOperation({
  operationId: 'listPets',
  method: 'GET',
  path: '/pets',
  tags: ['pets'],
  requestBody: { content: [ast.factory.createContent({ contentType: 'application/json' })] },
})
const schema = ast.factory.createSchema({ type: 'object', name: 'Pet' })

// Results are cached per options object and node, so each call gets its own options object.
const fresh = (): Options => ({ output: 'a' })

describe('resolveOptions', () => {
  it.each([
    { type: 'path', pattern: '^/pets$', other: '^/store$' },
    { type: 'contentType', pattern: 'application/json', other: 'application/xml' },
  ] as const)('filters an operation by $type', ({ type, pattern, other }) => {
    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [{ type, pattern }] })).toBeUndefined()
    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [{ type, pattern: other }] })).toStrictEqual({ output: 'a' })
  })

  it.each([
    { flag: 'global', pattern: /pets/g },
    { flag: 'sticky', pattern: /pets/y },
  ])('matches a $flag RegExp on every call', ({ pattern }) => {
    const exclude = [{ type: 'tag', pattern }] as const
    const other = ast.factory.createOperation({ operationId: 'b', method: 'GET', path: '/b', tags: ['pets'] })

    expect(resolveOptions<Options>(operation, { options: fresh(), exclude: [...exclude] })).toBeUndefined()
    expect(resolveOptions<Options>(other, { options: fresh(), exclude: [...exclude] })).toBeUndefined()
  })

  it('drops an operation outside include and merges the first matching override', () => {
    const override = [
      { type: 'tag', pattern: 'pets', options: { output: 'first' } },
      { type: 'path', pattern: 'pets', options: { output: 'second' } },
    ] as const

    expect(resolveOptions<Options>(operation, { options: fresh(), include: [{ type: 'tag', pattern: 'store' }] })).toBeUndefined()
    expect(resolveOptions<Options>(operation, { options: fresh(), include: [{ type: 'tag', pattern: 'pets' }], override: [...override] })).toStrictEqual({
      output: 'first',
    })
  })

  it('keeps the operations exclude does not match when include is empty', () => {
    expect(resolveOptions<Options>(operation, { options: fresh(), include: [], exclude: [{ type: 'tag', pattern: 'store' }] })).toStrictEqual({ output: 'a' })
  })

  it('applies only schemaName filters to a schema', () => {
    const unnamed = ast.factory.createSchema({ type: 'string' })

    expect(resolveOptions<Options>(schema, { options: fresh(), exclude: [{ type: 'schemaName', pattern: '^Pet$' }] })).toBeUndefined()
    expect(resolveOptions<Options>(schema, { options: fresh(), include: [{ type: 'tag', pattern: 'store' }] })).toStrictEqual({ output: 'a' })
    expect(resolveOptions<Options>(schema, { options: fresh(), include: [{ type: 'schemaName', pattern: 'Store' }] })).toBeUndefined()
    expect(resolveOptions<Options>(unnamed, { options: fresh(), exclude: [{ type: 'schemaName', pattern: '.*' }] })).toStrictEqual({ output: 'a' })
    expect(resolveOptions<Options>(schema, { options: fresh(), override: [{ type: 'schemaName', pattern: 'Pet', options: { output: 'b' } }] })).toStrictEqual({
      output: 'b',
    })
  })

  it('does not reuse an include-filtered result for a call without include', () => {
    const options = fresh()
    const exclude = [{ type: 'schemaName' as const, pattern: '^Other$' }]

    expect(resolveOptions<Options>(schema, { options, exclude, include: [{ type: 'schemaName', pattern: 'Store' }] })).toBeUndefined()
    expect(resolveOptions<Options>(schema, { options, exclude })).toBe(options)
  })
})
