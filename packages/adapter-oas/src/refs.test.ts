import { type ast, type Diagnostic, Diagnostics } from '@kubb/kit'
import { createRefs } from './refs.ts'
import { describe, expect, it, vi } from 'vitest'
import { adapterOas } from './adapter.ts'
import type { Document, SchemaObject } from './types.ts'

const petSchema: SchemaObject = { type: 'object', properties: { name: { type: 'string' } } }
const petNode = { type: 'object', properties: [{ name: 'name', schema: { type: 'string' } }] }

function buildDocument(schemas: Record<string, SchemaObject>, paths: Document['paths'] = {}): Document {
  return {
    openapi: '3.0.3',
    info: { title: '', version: '' },
    paths,
    components: { schemas: { Pet: petSchema, ...schemas } },
  } as Document
}

async function parseSchemas(schemas: Record<string, SchemaObject>): Promise<Record<string, ast.SchemaNode>> {
  const { node: input } = await adapterOas({ validate: false }).parse({ type: 'data', data: buildDocument(schemas) })
  return Object.fromEntries(input.schemas.map((schema) => [schema.name, schema]))
}

describe('refs.resolve', () => {
  it('resolves a local $ref to its schema', async () => {
    const { Order } = await parseSchemas({ Order: { $ref: '#/components/schemas/Pet' } })

    expect(Order).toMatchObject({ name: 'Order', ...petNode })
  })

  it.each([
    { title: 'an empty ref', $ref: '', expected: { type: 'ref', ref: '', schema: null } },
    { title: 'a non-local (external) ref', $ref: 'https://example.com/schemas/Pet', expected: { type: 'unknown' } },
  ])('does not resolve $title', async ({ $ref, expected }) => {
    const { Order } = await parseSchemas({ Order: { type: 'object', properties: { pet: { $ref } } } })

    expect(Order).toMatchObject({ type: 'object', properties: [{ name: 'pet', schema: expected }] })
  })

  it('reports a refNotFound diagnostic and falls back to unknown when the pointer cannot be resolved', async () => {
    const reported: Array<Diagnostic> = []
    const { Order } = await Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => parseSchemas({ Order: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Missing' } } } }),
    )

    expect(Order).toMatchObject({ type: 'object', properties: [{ name: 'pet', schema: { type: 'unknown' } }] })
    expect(reported).toContainEqual(
      expect.objectContaining({
        code: 'KUBB_REF_NOT_FOUND',
        severity: 'error',
        message: 'Could not find a definition for #/components/schemas/Missing.',
        location: { kind: 'schema', pointer: '#/components/schemas/Missing', ref: '#/components/schemas/Missing' },
      }),
    )
  })

  it.each([
    { title: 'an alias', member: { $ref: '#/components/schemas/PetAlias' } },
    { title: 'a $ref with a description', member: { $ref: '#/components/schemas/Pet', description: 'the pet' } },
  ])('takes the property of a required key from $title in an allOf member', async ({ member }) => {
    const { Order } = await parseSchemas({ PetAlias: { $ref: '#/components/schemas/Pet' }, Order: { allOf: [member], required: ['name'] } })

    expect(Order).toMatchObject({ type: 'intersection', members: [{ type: 'ref' }, { type: 'object', properties: [{ name: 'name', required: true }] }] })
  })

  it('reports an allOf member $ref that cannot be resolved while looking for a required key', async () => {
    const reported: Array<Diagnostic> = []
    await Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => parseSchemas({ Order: { allOf: [{ $ref: '#/components/schemas/Missing' }, { type: 'object' }], required: ['id'] } }),
    )

    expect(reported).toContainEqual(expect.objectContaining({ code: 'KUBB_REF_NOT_FOUND', severity: 'error' }))
  })

  it('resolves a $ref to a boolean `false` schema as never, without a diagnostic', async () => {
    const reported: Array<Diagnostic> = []
    const { Order } = await Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () =>
        parseSchemas({
          Never: false as unknown as SchemaObject,
          Order: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Never' } } },
        }),
    )

    expect(Order).toMatchObject({
      type: 'object',
      properties: [{ name: 'pet', schema: { type: 'ref', ref: '#/components/schemas/Never', schema: { type: 'never' } } }],
    })
    expect(reported.filter((diagnostic) => diagnostic.code === 'KUBB_REF_NOT_FOUND')).toStrictEqual([])
  })

  it('unescapes ~1 and ~0 tokens and keeps an encoded slash inside its token', async () => {
    const document = buildDocument(
      {
        'a~b': { type: 'string' },
        'a/b': { type: 'number' },
        Order: {
          type: 'object',
          properties: { tilde: { $ref: '#/components/schemas/a~0b' }, slash: { $ref: '#/components/schemas/a%2Fb' } },
        },
      },
      { '/pets': { get: { operationId: 'listPets', responses: { '200': { description: 'OK' } } } }, '/alias': { $ref: '#/paths/~1pets' } },
    )
    const { node: input } = await adapterOas({ validate: false }).parse({ type: 'data', data: document })
    const Order = input.schemas.find((schema) => schema.name === 'Order')

    expect(Order).toMatchObject({
      properties: [
        { name: 'tilde', schema: { type: 'ref', schema: { type: 'string' } } },
        { name: 'slash', schema: { type: 'ref', schema: { type: 'number' } } },
      ],
    })
    expect(input.operations.map((operation) => operation.path)).toStrictEqual(['/pets', '/alias'])
  })

  it.each(['#/components/schemas/100%', '#/components/schemas/constructor'])('treats %s as an unresolved ref', ($ref) => {
    const refs = createRefs(buildDocument({}))

    expect(refs.resolve($ref, { report: false })).toBeNull()
    expect(() => refs.resolve($ref)).toThrow(`Could not find a definition for ${$ref}.`)
  })

  it('throws when the pointer cannot be resolved outside a build scope', async () => {
    const document = buildDocument({}, { '/pets': { get: { responses: { '200': { $ref: '#/components/responses/Missing' } } } } })

    await expect(adapterOas({ validate: false }).parse({ type: 'data', data: document })).rejects.toThrow(
      'Could not find a definition for #/components/responses/Missing.',
    )
  })
})

describe('refs.derefKeepingRef', () => {
  it.each([
    { $ref: '#/components/schemas/Pet', expected: { name: 'Pet', schema: petNode } },
    {
      $ref: '#/components/schemas/Order',
      expected: { name: 'Order', schema: { type: 'object', properties: [{ name: 'pet', schema: { type: 'ref', name: 'Pet' } }] } },
    },
  ])('resolves a $$ref body and keeps the ref identity on the node', async ({ $ref, expected }) => {
    const document = buildDocument(
      { Order: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Pet' } } } },
      { '/pets': { post: { requestBody: { content: { 'application/json': { schema: { $ref } } } }, responses: {} } } },
    )
    const { node: input } = await adapterOas({ validate: false }).parse({ type: 'data', data: document })

    expect(input.operations[0]?.requestBody?.content?.[0]?.schema).toMatchObject({ type: 'ref', ref: $ref, ...expected })
  })
})

describe('refs.resolveNode', () => {
  const ref = '#/components/schemas/Pet'
  const node = { type: 'string' } as ast.SchemaNode

  it('throws an error from the converter instead of returning null', () => {
    const refs = createRefs(buildDocument({}))

    expect(() =>
      refs.resolveNode(ref, () => {
        throw new TypeError('converter bug')
      }),
    ).toThrow('converter bug')
  })

  it('ends the cycle guard when the converter throws, so the next call parses the ref', () => {
    const refs = createRefs(buildDocument({}))
    const parse = (): ast.SchemaNode => {
      throw new TypeError('converter bug')
    }

    expect(() => refs.resolveNode(ref, parse)).toThrow()
    expect(refs.resolveNode(ref, () => node)).toBe(node)
  })

  it('returns null for a missing ref outside a build', () => {
    const refs = createRefs(buildDocument({}))

    expect(refs.resolveNode('#/components/schemas/Missing', () => node)).toBeNull()
  })
})

describe('refs.resolveMergedNode', () => {
  it('parses once per key, and returns null for a ref that is being parsed', () => {
    const refs = createRefs(buildDocument({}))
    const ref = '#/components/schemas/Pet'
    const node = { type: 'string' } as ast.SchemaNode
    const parse = vi.fn(() => {
      expect(refs.resolveMergedNode(ref, 'inner', () => node)).toBeNull()

      return node
    })

    expect([refs.resolveMergedNode(ref, 'outer', parse), refs.resolveMergedNode(ref, 'outer', parse)]).toStrictEqual([node, node])
    expect(parse).toHaveBeenCalledOnce()
  })
})
