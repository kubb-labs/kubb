import { ast } from '@kubb/kit'
import { describe, expect, it, test } from 'vitest'
import { adapterOas } from '../../adapter.ts'
import { createSchemaParser, type SchemaParserOptions } from '../../schemaParser.ts'
import { createRefs } from '../../refs.ts'
import { collectSiblingProperties } from './composition.ts'
import type { Document, SchemaObject } from '../../types.ts'

const emptyDocument = { openapi: '3.0.0', info: { title: '', version: '' }, paths: {} } as Document
const emptyCtx: SchemaParserOptions = { document: emptyDocument, refs: createRefs(emptyDocument) }

function parseSchema(ctx: SchemaParserOptions, { schema, name }: { schema: SchemaObject; name?: string }): ast.SchemaNode {
  return createSchemaParser(ctx).parse({ schema, name })
}

async function parseOas(data: unknown): Promise<ast.InputNode> {
  return (await adapterOas({ validate: false }).parse({ type: 'data', data })).node
}

function findSchema(root: ast.InputNode, name: string): ast.SchemaNode | undefined {
  return root.schemas.find((schema) => schema.name === name)
}

describe.each(['oneOf', 'anyOf'] as const)('%s parent required properties', (keyword) => {
  test.each(['any'] as const)('keeps undeclared required keys unconstrained with emptySchemaType=%s', async (emptySchemaType) => {
    const { node: root } = await adapterOas({ validate: false, emptySchemaType }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'Required key', version: '1' },
        paths: {},
        components: {
          schemas: {
            Pet: {
              type: 'object',
              required: ['missing'],
              [keyword]: [
                { type: 'object', properties: { a: { type: 'string' } } },
                { type: 'object', properties: { b: { type: 'string' } } },
              ],
            },
          },
        },
      },
    })
    const members = ast.schema.narrow(root.schemas[0], ast.schema.types.intersection)!.members!
    expect(ast.schema.narrow(members.at(-1), ast.schema.types.object)!.properties).toMatchObject([
      { name: 'missing', required: true, schema: { type: ast.schema.types.unknown } },
    ])
  })

  test.each([
    { openapi: '3.0.0', references: true, siblings: true },
    { openapi: '3.1.0', references: true, siblings: true },
    { openapi: '3.0.0', references: true, siblings: false },
    { openapi: '3.1.0', references: true, siblings: false },
  ])('preserves required member keys in $openapi with references=$references and siblings=$siblings', async ({ openapi, references, siblings }) => {
    const a = { type: 'object', properties: { a: { type: 'string', nullable: true } } }
    const b = { type: 'object', properties: { b: { type: 'string' } } }
    const { node: root } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi,
        info: { title: 'Required member fields', version: '1' },
        paths: {},
        components: {
          schemas: {
            A: a,
            B: b,
            Pet: {
              type: 'object',
              description: 'Parent description',
              required: siblings ? ['a', 'shared'] : ['a'],
              ...(siblings ? { properties: { shared: { type: 'string' } } } : {}),
              [keyword]: references ? [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }] : [a, b],
            },
          },
        },
      },
    })
    const pet = root.schemas.find((node) => node.name === 'Pet')!
    expect(pet).toMatchObject({ type: ast.schema.types.intersection, description: 'Parent description' })
    const members = ast.schema.narrow(pet, ast.schema.types.intersection)!.members!
    const union = ast.schema.narrow(members[0], ast.schema.types.union)!
    expect(union.strategy).toBe(keyword === 'oneOf' ? 'one' : 'any')
    expect(union.members).toHaveLength(2)
    const required = ast.schema.narrow(members.at(-1), ast.schema.types.object)!
    expect(required.properties).toMatchObject([{ name: 'a', required: true, schema: { type: ast.schema.types.unknown } }])
    expect(required.properties[0]!.schema.optional).toBeUndefined()
    expect(required.properties[0]!.schema.nullish).toBeUndefined()
    expect(
      ast.schema.narrow(
        root.schemas.find((node) => node.name === 'A')!,
        ast.schema.types.object,
      )!.properties[0]!,
    ).toMatchObject({ required: false, schema: { type: ast.schema.types.string, nullable: true } })
    if (siblings) {
      expect(ast.schema.narrow(members[1], ast.schema.types.object)!.properties).toMatchObject([{ name: 'shared', required: true }])
    }
  })

  test('keeps declared property types inside their own variants', async () => {
    const { node: root } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'Required member types', version: '1' },
        paths: {},
        components: {
          schemas: {
            Pet: {
              type: 'object',
              required: ['value'],
              [keyword]: [
                { type: 'object', properties: { value: { type: 'string' } } },
                { type: 'object', properties: { value: { type: 'number' } } },
              ],
            },
          },
        },
      },
    })
    const members = ast.schema.narrow(root.schemas[0], ast.schema.types.intersection)!.members!
    const required = ast.schema.narrow(members.at(-1), ast.schema.types.object)!.properties[0]!
    expect(required.required).toBe(true)
    expect(required.schema.type).toBe(ast.schema.types.unknown)
    expect(ast.schema.narrow(members[0], ast.schema.types.union)!.members).toMatchObject([
      { type: ast.schema.types.object, properties: [{ name: 'value', schema: { type: ast.schema.types.string } }] },
      { type: ast.schema.types.object, properties: [{ name: 'value', schema: { type: ast.schema.types.number } }] },
    ])
  })
})

describe('sibling type on oneOf / anyOf members', () => {
  it('keeps a sibling binary type on members that only add a media type', () => {
    const node = parseSchema(emptyCtx, {
      schema: { type: 'string', format: 'binary', anyOf: [{ contentMediaType: 'image/png' }, { contentMediaType: 'image/jpeg' }] },
    })

    expect(ast.schema.narrow(node, 'union')?.members).toMatchObject([
      { type: 'blob', content: { mediaType: 'image/png' } },
      { type: 'blob', content: { mediaType: 'image/jpeg' } },
    ])
  })

  it.each(['oneOf', 'anyOf'] as const)('keeps a sibling integer type on %s members that only add bounds', (keyword) => {
    const node = parseSchema(emptyCtx, { schema: { type: 'integer', [keyword]: [{ minimum: 10 }, { maximum: 0 }] } })

    expect(ast.schema.narrow(node, 'union')?.members).toMatchObject([
      { type: 'integer', min: 10 },
      { type: 'integer', max: 0 },
    ])
  })

  it('keeps the own type of a member and skips multi-type parents', () => {
    const own = parseSchema(emptyCtx, { schema: { type: 'string', anyOf: [{ type: 'number' }, { format: 'uuid' }] } })
    const multi = parseSchema(emptyCtx, { schema: { type: ['string', 'number'], anyOf: [{ minimum: 1 }, { minLength: 1 }] } })

    expect(ast.schema.narrow(own, 'union')?.members?.map((member) => member.type)).toStrictEqual(['number', 'uuid'])
    expect(ast.schema.narrow(multi, 'union')?.members?.map((member) => member.type)).toStrictEqual(['number', 'string'])
  })
})

describe('parseSchema enum next to a nullable type or a union', () => {
  const Color = { type: 'string', enum: ['red', 'green', 'blue'] }
  const documents = {
    '3.1.0': {
      status: { type: ['string', 'null'], enum: ['draft', 'published'] },
      color: { oneOf: [{ $ref: '#/components/schemas/Color' }, { type: 'null' }], enum: ['red', 'green'] },
    },
    '3.0.3': {
      status: { type: 'string', nullable: true, enum: ['draft', 'published'] },
      color: { allOf: [{ $ref: '#/components/schemas/Color' }], nullable: true, enum: ['red', 'green'] },
    },
  }

  it.each([
    { openapi: '3.1.0', nullable: undefined },
    { openapi: '3.0.3', nullable: true },
  ] as const)('applies the sibling enum in OpenAPI $openapi', async ({ openapi, nullable }) => {
    const root = await parseOas({
      openapi,
      info: { title: 'Enums', version: '1' },
      paths: {},
      components: { schemas: { Color, Example: { type: 'object', properties: documents[openapi] } } },
    })
    const [status, color] = ast.schema.narrow(findSchema(root, 'Example'), 'object')!.properties!

    expect(status!.schema).toMatchObject({ type: 'enum', enumValues: ['draft', 'published'], nullable })
    expect(color!.schema).toMatchObject({
      type: 'intersection',
      members: [
        { type: 'union', members: [{ type: 'ref' }, { type: 'null' }] },
        { type: 'enum', enumValues: ['red', 'green'], nullable },
      ],
    })
  })

  it('keeps null out of the sibling enum of a non-nullable union in OpenAPI 3.0', async () => {
    const root = await parseOas({
      openapi: '3.0.3',
      info: { title: 'Enums', version: '1' },
      paths: {},
      components: { schemas: { Color, Example: { oneOf: [{ $ref: '#/components/schemas/Color' }], enum: ['red', 'green'] } } },
    })

    expect(findSchema(root, 'Example')).toMatchObject({
      type: 'intersection',
      members: [{ type: 'union' }, { type: 'enum', enumValues: ['red', 'green'], nullable: undefined }],
    })
  })

  it('keeps null in the sibling enum when a referenced union member is nullable in OpenAPI 3.0', async () => {
    const root = await parseOas({
      openapi: '3.0.3',
      info: { title: 'Enums', version: '1' },
      paths: {},
      components: {
        schemas: { Color: { ...Color, nullable: true }, Example: { oneOf: [{ $ref: '#/components/schemas/Color' }], enum: ['red', 'green'] } },
      },
    })

    expect(findSchema(root, 'Example')).toMatchObject({ members: [{ type: 'union' }, { type: 'enum', enumValues: ['red', 'green'], nullable: true }] })
  })

  it('applies the sibling enum to a union with required keys', () => {
    const node = parseSchema(emptyCtx, { schema: { oneOf: [{ type: 'object' }, { type: 'null' }], required: ['id'], enum: [{ id: 1 }] } as SchemaObject })

    expect(node).toMatchObject({ type: 'intersection', members: [{ type: 'intersection' }, { type: 'enum' }] })
  })

  it('drops null from a multi-type array whose enum leaves it out', () => {
    const node = parseSchema(emptyCtx, { schema: { type: ['string', 'number', 'null'], enum: ['a', 1] } as SchemaObject })

    expect(node).toMatchObject({ type: 'union', nullable: undefined })
    expect(ast.schema.narrow(node, ast.schema.types.union)!.members).not.toContainEqual(expect.objectContaining({ type: 'null' }))
  })
})

describe('keywords next to a $ref', () => {
  const document = {
    openapi: '3.1.0',
    info: { title: 'Ref keywords', version: '1' },
    paths: {},
    components: {
      schemas: {
        Text: { type: 'string' },
        Count: { type: 'integer' },
        Tags: { type: 'array', items: { type: 'string' } },
        NullableText: { type: ['string', 'null'] },
        TextAlias: { $ref: '#/components/schemas/Text' },
        Short: { type: 'string', maxLength: 20 },
        Status: { type: 'string', enum: ['on', 'off'] },
        TextOrCount: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
        Pet: { type: 'object', properties: { id: { type: 'string' } } },
        CompanyMail: { type: 'string', pattern: '@example[.]com$' },
        Switches: { type: 'array', items: { type: 'string', enum: ['on', 'off'] } },
        Anything: true,
        Positive: { type: 'number', minimum: 0 },
        Email: { type: 'string', format: 'email' },
        BigCount: { type: 'integer', format: 'int64' },
        SmallCount: { type: 'integer', format: 'int32' },
        Bytes: { type: 'string', format: 'byte' },
        PatternEmail: { type: 'string', format: 'email', pattern: '^a' },
        Sampled: { type: 'string', examples: ['base'] },
        NotNullText: { type: 'string', nullable: false },
      },
    },
  } as unknown as Document
  const ctx: SchemaParserOptions = { document, refs: createRefs(document) }
  const usages: Array<[string, (ref: string, keywords: SchemaObject) => SchemaObject]> = [
    ['$ref', (ref, keywords) => ({ $ref: ref, ...keywords })],
    ['one-member allOf', (ref, keywords) => ({ allOf: [{ $ref: ref }], ...keywords })],
  ]

  it('keeps the reference when another allOf member holds if/then', () => {
    const ref = '#/components/schemas/Text'
    const schema = { allOf: [{ $ref: ref }, { if: { maxLength: 1 }, then: { pattern: '^a$' } }], maxLength: 2 } as SchemaObject

    expect(parseSchema(ctx, { schema })).not.toMatchObject({ type: 'string', max: 2 })
  })

  it.each([
    { openapi: '3.0.3', name: { type: 'ref' }, title: { type: 'string', max: 20 } },
    { openapi: '3.1.0', name: { type: 'string', max: 10 }, title: { type: 'string', max: 20 } },
  ])('follows OpenAPI $openapi for keywords next to a bare reference and a one-member allOf', async ({ openapi, name, title }) => {
    const root = await parseOas({
      openapi,
      info: { title: 'Ref keywords', version: '1' },
      paths: {},
      components: {
        schemas: {
          Text: { type: 'string' },
          Item: {
            type: 'object',
            properties: {
              name: { $ref: '#/components/schemas/Text', maxLength: 10 },
              title: { allOf: [{ $ref: '#/components/schemas/Text' }], maxLength: 20 },
            },
          },
        },
      },
    })
    const item = findSchema(root, 'Item') as ast.ObjectSchemaNode

    expect(item.properties.find((property) => property.name === 'name')?.schema).toMatchObject(name)
    expect(item.properties.find((property) => property.name === 'title')?.schema).toMatchObject(title)
  })

  describe.each(usages)('beside a %s', (_usage, toSchema) => {
    it.each([
      {
        title: 'maxLength and pattern to a string',
        target: 'Text',
        keywords: { maxLength: 10, pattern: '^[a-z]+$' },
        expected: { type: 'string', max: 10, pattern: '^[a-z]+$' },
      },
      {
        title: 'a format to a string',
        target: 'Text',
        keywords: { format: 'email', description: 'Contact' },
        expected: { type: 'email', description: 'Contact' },
      },
      { title: 'maximum to an integer', target: 'Count', keywords: { maximum: 5 }, expected: { type: 'integer', max: 5 } },
      { title: 'maxItems to an array', target: 'Tags', keywords: { maxItems: 3 }, expected: { type: 'array', max: 3, items: [{ type: 'string' }] } },
      { title: 'minLength to a nullable string', target: 'NullableText', keywords: { minLength: 1 }, expected: { type: 'string', min: 1, nullable: true } },
      { title: 'minLength through an alias', target: 'TextAlias', keywords: { minLength: 1 }, expected: { type: 'string', min: 1 } },
      {
        title: 'an example over the examples of the target',
        target: 'Sampled',
        keywords: { maxLength: 10, example: 'usage' },
        expected: { type: 'string', max: 10, examples: ['usage'] },
      },
      { title: 'maxLength to an email', target: 'Email', keywords: { maxLength: 10 }, expected: { type: 'email', max: 10 } },
      { title: 'a format and maxLength to a string', target: 'Text', keywords: { format: 'email', maxLength: 10 }, expected: { type: 'email', max: 10 } },
      {
        title: 'maximum to an int32 that shares its format',
        target: 'SmallCount',
        keywords: { format: 'int32', maximum: 5 },
        expected: { primitive: 'integer', format: 'int32', max: 5 },
      },
      { title: 'maximum to an int64', target: 'BigCount', keywords: { maximum: 5 }, expected: { primitive: 'integer', max: 5 } },
      { title: 'maxLength to a byte string', target: 'Bytes', keywords: { maxLength: 10 }, expected: { type: 'string', max: 10 } },
      {
        title: 'an x-nullable over the nullable of the target',
        target: 'NotNullText',
        keywords: { maxLength: 10, 'x-nullable': true },
        expected: { type: 'string', max: 10, nullable: true },
      },
    ])('applies $title', ({ target, keywords, expected }) => {
      expect(parseSchema(ctx, { schema: toSchema(`#/components/schemas/${target}`, keywords) })).toMatchObject(expected)
    })

    it.each([
      { title: 'an enum', target: 'Status', keywords: { maxLength: 2 } },
      { title: 'a union', target: 'TextOrCount', keywords: { maximum: 5 } },
      { title: 'an object', target: 'Pet', keywords: { maxLength: 2 } },
      { title: 'a target with another bound', target: 'Short', keywords: { maxLength: 30 } },
      { title: 'a pattern a new format would drop', target: 'CompanyMail', keywords: { format: 'email' } },
      { title: 'a pattern next to it that a new format would drop', target: 'Text', keywords: { format: 'email', pattern: '@x$' } },
      { title: 'a formatted target that would drop the pattern', target: 'Email', keywords: { pattern: '^a' } },
      { title: 'a formatted target that repeats a pattern it drops', target: 'PatternEmail', keywords: { pattern: '^a', maxLength: 10 } },
      { title: 'a number a new format would turn into a string', target: 'Count', keywords: { format: 'email' } },
      { title: 'an array a new format would turn into a string', target: 'Tags', keywords: { format: 'email' } },
      { title: 'items the usage would replace', target: 'Switches', keywords: { maxItems: 3, items: { type: 'string' as const } } },
      { title: 'a boolean schema', target: 'Anything', keywords: { maxLength: 2 } },
      {
        title: 'a target a union next to it would drop',
        target: 'Positive',
        keywords: {
          maximum: 10,
          anyOf: [
            { type: 'integer' as const, multipleOf: 2 },
            { type: 'integer' as const, multipleOf: 3 },
          ],
        },
      },
    ])('keeps the reference to $title', ({ target, keywords }) => {
      const ref = `#/components/schemas/${target}`

      expect(parseSchema(ctx, { schema: toSchema(ref, keywords) })).toMatchObject({ type: 'ref', ref })
    })

    it('keeps a reference where the target refers back to itself', () => {
      const ref = '#/components/schemas/Tree'
      const tree = { type: 'array', items: toSchema(ref, { maxItems: 3 }) } as SchemaObject
      const treeDocument = { ...document, components: { schemas: { Tree: tree } } } as Document

      expect(parseSchema({ document: treeDocument, refs: createRefs(treeDocument) }, { schema: tree })).toMatchObject({
        type: 'array',
        items: [{ type: 'array', max: 3, items: [{ type: 'ref', ref }] }],
      })
    })

    it('parses a target that several positions share once', () => {
      const ref = (level: number) => `#/components/schemas/Level${level}`
      const schemas: Record<string, SchemaObject> = { Level0: { type: 'array', items: { type: 'string' } } }
      for (let level = 1; level <= 3; level++) {
        schemas[`Level${level}`] = { type: 'array', prefixItems: Array.from({ length: 10 }, () => toSchema(ref(level - 1), { minItems: 1 })) }
      }
      const levelsDocument = { ...document, components: { schemas } } as Document
      const node = parseSchema({ document: levelsDocument, refs: createRefs(levelsDocument) }, { schema: toSchema(ref(3), { minItems: 1 }) })
      const [first, ...rest] = ast.schema.narrow(node, 'tuple')!.items!
      const [inner, ...innerRest] = ast.schema.narrow(first, 'tuple')!.items!

      expect(rest.every((item) => item === first)).toBe(true)
      expect(innerRest.every((item) => item === inner)).toBe(true)
    })
  })
})

describe('collectSiblingProperties', () => {
  it('keeps an own `__proto__` property from an allOf member and from the outer properties', () => {
    const member = JSON.parse('{ "properties": { "__proto__": { "type": "string" }, "name": { "type": "string" } } }') as SchemaObject
    const outer = JSON.parse('{ "__proto__": { "type": "integer" } }') as Record<string, unknown>

    const fromMember = collectSiblingProperties([member], emptyCtx.refs)
    const fromOuter = collectSiblingProperties([], emptyCtx.refs, outer)

    expect(Object.keys(fromMember)).toStrictEqual(['__proto__', 'name'])
    expect(Object.getOwnPropertyDescriptor(fromMember, '__proto__')?.value).toStrictEqual({ type: 'string' })
    expect(Object.getOwnPropertyDescriptor(fromOuter, '__proto__')?.value).toStrictEqual({ type: 'integer' })
  })
})
