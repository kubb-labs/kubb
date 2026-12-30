import { ast, type Diagnostic, Diagnostics } from '@kubb/kit'
import type { SchemaObject } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import { adapterOas } from './adapter.ts'
import type { Document } from './types.ts'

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

function propertyOf(node: ast.SchemaNode | undefined, name: string): ast.SchemaNode | undefined {
  return node?.type === 'object' ? node.properties.find((property) => property.name === name)?.schema : undefined
}

describe('refs.resolve', () => {
  it('resolves a local $ref to its schema', async () => {
    const { Order } = await parseSchemas({ Order: { $ref: '#/components/schemas/Pet' } })

    expect(Order).toMatchObject({ name: 'Order', ...petNode })
  })

  it.each([
    { title: 'an empty ref', $ref: '', expected: { type: 'ref', ref: '' } },
    { title: 'a non-local (external) ref', $ref: 'https://example.com/schemas/Pet', expected: { type: 'unknown' } },
  ])('does not resolve $title', async ({ $ref, expected }) => {
    const { Order } = await parseSchemas({ Order: { type: 'object', properties: { pet: { $ref } } } })

    expect(Order).toMatchObject({ type: 'object', properties: [{ name: 'pet', schema: expected }] })
    expect(ast.ref.getTarget(propertyOf(Order, 'pet'))).toBeUndefined()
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

    expect(Order).toMatchObject({ type: 'object', properties: [{ name: 'pet', schema: { type: 'ref', ref: '#/components/schemas/Never' } }] })
    expect(ast.ref.getTarget(propertyOf(Order, 'pet'))).toMatchObject({ type: 'never' })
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

    expect(ast.ref.getTarget(propertyOf(Order, 'tilde'))).toMatchObject({ type: 'string' })
    expect(ast.ref.getTarget(propertyOf(Order, 'slash'))).toMatchObject({ type: 'number' })
    expect(input.operations.map((operation) => operation.path)).toStrictEqual(['/pets', '/alias'])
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
    { $ref: '#/components/schemas/Pet', name: 'Pet', target: petNode },
    {
      $ref: '#/components/schemas/Order',
      name: 'Order',
      target: { type: 'object', properties: [{ name: 'pet', schema: { type: 'ref', name: 'Pet' } }] },
    },
  ])('resolves a $$ref body and keeps the ref identity on the node', async ({ $ref, name, target }) => {
    const document = buildDocument(
      { Order: { type: 'object', properties: { pet: { $ref: '#/components/schemas/Pet' } } } },
      { '/pets': { post: { requestBody: { content: { 'application/json': { schema: { $ref } } } }, responses: {} } } },
    )
    const { node: input } = await adapterOas({ validate: false }).parse({ type: 'data', data: document })

    const schema = input.operations[0]?.requestBody?.content?.[0]?.schema

    expect(schema).toMatchObject({ type: 'ref', ref: $ref, name })
    expect(ast.ref.getTarget(schema)).toMatchObject(target)
  })
})

describe('refs.deref', () => {
  // With `alias`, each `$ref` points at a component that is a `$ref` itself.
  function petsDocument({ alias }: { alias: boolean }): Document {
    const $ref = (group: string) => ({ $ref: `#/components/${group}/${alias ? 'Alias' : 'Pets'}` })
    const component = (group: string, value: unknown) => ({ Alias: { $ref: `#/components/${group}/Pets` }, Pets: value })
    const content = { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } }

    return {
      openapi: '3.1.0',
      info: { title: '', version: '' },
      paths: {
        '/pets': {
          post: { operationId: 'addPets', parameters: [$ref('parameters')], requestBody: $ref('requestBodies'), responses: { 200: $ref('responses') } },
        },
        '/shared': $ref('pathItems'),
      },
      components: {
        schemas: { Pet: petSchema },
        parameters: component('parameters', { name: 'limit', in: 'query', schema: { type: 'integer' } }),
        requestBodies: component('requestBodies', { content }),
        responses: component('responses', { description: 'Every pet', headers: { 'x-total': $ref('headers') }, content }),
        headers: component('headers', { schema: { type: 'integer' } }),
        pathItems: component('pathItems', { get: { operationId: 'shared', responses: { 204: { description: 'Nothing' } } } }),
      },
    } as Document
  }

  it('reads a component that is an alias like the component it points at', async () => {
    const parse = (alias: boolean) => adapterOas({ validate: false }).parse({ type: 'data', data: petsDocument({ alias }) })
    const [aliased, direct] = await Promise.all([parse(true), parse(false)])

    expect(aliased.node.operations.map(({ operationId }) => operationId)).toStrictEqual(['addPets', 'shared'])
    expect(aliased.node.operations).toStrictEqual(direct.node.operations)
  })
})
