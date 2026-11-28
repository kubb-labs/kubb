import { describe, expect, it } from 'vitest'
import { createContent } from '../nodes/content.ts'
import { createOperation } from '../nodes/operation.ts'
import { createParameter } from '../nodes/parameter.ts'
import { createProperty } from '../nodes/property.ts'
import { createResponse } from '../nodes/response.ts'
import { createSchema } from '../nodes/schema.ts'
import { collectImportedRefNames, collectSchemaRefs, collectUsedSchemaNames, findCircularSchemas } from './schemaGraph.ts'

describe('findCircularSchemas', () => {
  it('detects an indirect cycle through refs nested in unions and arrays and skips acyclic schemas', () => {
    const Category = createSchema({ type: 'object', name: 'Category', properties: [] })
    const Pet = createSchema({
      type: 'union',
      name: 'Pet',
      members: [createSchema({ type: 'null' }), createSchema({ type: 'ref', name: 'Cat', ref: '#/components/schemas/Cat' })],
    })
    const Cat = createSchema({
      type: 'object',
      name: 'Cat',
      properties: [
        createProperty({ name: 'category', required: false, schema: createSchema({ type: 'ref', name: 'Category', ref: '#/components/schemas/Category' }) }),
        createProperty({
          name: 'friends',
          required: false,
          schema: createSchema({ type: 'array', items: [createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet' })] }),
        }),
      ],
    })

    expect(findCircularSchemas([Category, Pet, Cat])).toStrictEqual(new Set(['Pet', 'Cat']))
  })

  it('detects a direct self-loop', () => {
    const TreeNode = createSchema({
      type: 'object',
      name: 'TreeNode',
      properties: [
        createProperty({ name: 'parent', required: false, schema: createSchema({ type: 'ref', name: 'TreeNode', ref: '#/components/schemas/TreeNode' }) }),
      ],
    })

    expect(findCircularSchemas([TreeNode])).toStrictEqual(new Set(['TreeNode']))
  })

  it('matches a per-schema reachability check on random graphs, in input order', () => {
    const ref = (name: string) => createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
    let seed = 7
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }

    for (let round = 0; round < 50; round++) {
      const size = 1 + Math.floor(random() * 12)
      const edges = new Map<string, Array<string>>()
      for (let i = 0; i < size; i++) {
        const targets = Array.from({ length: Math.floor(random() * 3) }, () => `S${Math.floor(random() * (size + 2))}`)
        edges.set(`S${i}`, targets)
      }
      const schemas = [...edges].map(([name, targets]) =>
        createSchema({ type: 'object', name, properties: targets.map((target, i) => createProperty({ name: `p${i}`, required: false, schema: ref(target) })) }),
      )

      const reachesItself = (start: string): boolean => {
        const visited = new Set<string>()
        const stack = [...(edges.get(start) ?? [])]
        while (stack.length > 0) {
          const name = stack.pop()!
          if (name === start) return true
          if (visited.has(name)) continue
          visited.add(name)
          stack.push(...(edges.get(name) ?? []))
        }
        return false
      }
      const expected = [...edges.keys()].filter(reachesItself)

      expect([...findCircularSchemas(schemas)]).toStrictEqual(expected)
    }
  })

  it('does not overflow the stack on a 20,000 schema ref chain', () => {
    const size = 20_000
    const schemas = Array.from({ length: size }, (_, i) =>
      createSchema({
        type: 'object',
        name: `S${i}`,
        properties:
          i + 1 < size
            ? [
                createProperty({
                  name: 'next',
                  required: false,
                  schema: createSchema({ type: 'ref', name: `S${i + 1}`, ref: `#/components/schemas/S${i + 1}` }),
                }),
              ]
            : [],
      }),
    )

    expect(findCircularSchemas(schemas).size).toBe(0)
  })
})

describe('schemas inside conditionals, contains and content', () => {
  const ref = (name: string) => createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
  const node = createSchema({
    type: 'object',
    name: 'Order',
    properties: [
      createProperty({
        name: 'labels',
        required: false,
        schema: createSchema({ type: 'array', items: [createSchema({ type: 'string' })], contains: { schema: ref('Label') } }),
      }),
      createProperty({
        name: 'meta',
        required: false,
        schema: createSchema({ type: 'string', content: { mediaType: 'application/json', schema: ref('Meta') } }),
      }),
    ],
    conditionals: [{ if: createSchema({ type: 'object', properties: [] }), then: ref('Card') }],
  })

  it('counts them for cycles and used schemas', () => {
    const Card = createSchema({ type: 'object', name: 'Card', properties: [createProperty({ name: 'order', required: false, schema: ref('Order') })] })

    expect(collectSchemaRefs(node)).toStrictEqual(new Set(['Label', 'Meta', 'Card']))
    expect(findCircularSchemas([node, Card])).toStrictEqual(new Set(['Order', 'Card']))
  })

  it('imports them only with checks', () => {
    expect(collectImportedRefNames(node)).toStrictEqual([])
    expect(collectImportedRefNames(node, { checks: true })).toStrictEqual(['Label', 'Meta', 'Card'])
  })

  it('leaves out checks no printer emits', () => {
    const inert = createSchema({
      type: 'object',
      name: 'Inert',
      properties: [
        createProperty({ name: 'tags', required: false, schema: createSchema({ type: 'array', contains: { schema: ref('Tag'), min: 0 } }) }),
        createProperty({ name: 'raw', required: false, schema: createSchema({ type: 'string', content: { mediaType: 'text/plain', schema: ref('Raw') } }) }),
        createProperty({
          name: 'blob',
          required: false,
          schema: createSchema({ type: 'string', content: { mediaType: 'application/json', encoding: 'base64', schema: ref('Blob') } }),
        }),
        createProperty({ name: 'some', required: false, schema: createSchema({ type: 'array', contains: { schema: ref('Some'), min: 0, max: 2 } }) }),
      ],
    })

    expect(collectImportedRefNames(inert, { checks: true })).toStrictEqual(['Some'])
  })
})

describe('collectImportedRefNames', () => {
  it('collects pointer-carrying ref names in first-occurrence order, de-duplicated, preferring targetName', () => {
    const schema = createSchema({
      type: 'object',
      name: 'Pet',
      properties: [
        createProperty({ name: 'category', required: false, schema: createSchema({ type: 'ref', name: 'Category', ref: '#/components/schemas/Category' }) }),
        createProperty({
          name: 'tags',
          required: false,
          schema: createSchema({ type: 'array', items: [createSchema({ type: 'ref', name: 'Tag', ref: '#/components/schemas/Tag' })] }),
        }),
        createProperty({ name: 'primary', required: false, schema: createSchema({ type: 'ref', name: 'Category', ref: '#/components/schemas/Category' }) }),
        createProperty({
          name: 'order',
          required: false,
          schema: createSchema({ type: 'ref', name: 'Order', ref: '#/components/schemas/Order', targetName: 'OrderSchema' }),
        }),
      ],
    })

    expect(collectImportedRefNames(schema)).toStrictEqual(['Category', 'Tag', 'OrderSchema'])
  })

  it('skips refs without a $ref pointer, such as union members pointing at a sibling', () => {
    const schema = createSchema({
      type: 'union',
      members: [createSchema({ type: 'ref', name: 'PetApplicationJson' }), createSchema({ type: 'ref', name: 'PetTextPlain' })],
    })

    expect(collectImportedRefNames(schema)).toStrictEqual([])
  })
})

describe('collectSchemaRefs', () => {
  it('collects every resolvable ref name, including refs without a $ref pointer', () => {
    const schema = createSchema({
      type: 'object',
      name: 'Pet',
      properties: [
        createProperty({ name: 'category', required: false, schema: createSchema({ type: 'ref', name: 'Category', ref: '#/components/schemas/Category' }) }),
        createProperty({
          name: 'variant',
          required: false,
          schema: createSchema({ type: 'union', members: [createSchema({ type: 'ref', name: 'PetApplicationJson' })] }),
        }),
      ],
    })

    expect(collectSchemaRefs(schema)).toStrictEqual(new Set(['Category', 'PetApplicationJson']))
  })
})

describe('collectUsedSchemaNames', () => {
  const itemStatusSchema = createSchema({ type: 'enum', name: 'ItemStatus', enumValues: ['ACTIVE', 'INACTIVE'] })
  const orderStatusSchema = createSchema({ type: 'enum', name: 'OrderStatus', enumValues: ['NEW', 'SHIPPED'] })
  const itemsResponseSchema = createSchema({
    type: 'object',
    name: 'ItemsResponse',
    properties: [createProperty({ name: 'items', required: false, schema: createSchema({ type: 'array', items: [createSchema({ type: 'string' })] }) })],
  })
  const ordersResponseSchema = createSchema({ type: 'object', name: 'OrdersResponse', properties: [] })

  const schemas = [itemStatusSchema, orderStatusSchema, itemsResponseSchema, ordersResponseSchema]

  const getItemsOp = createOperation({
    operationId: 'getItems',
    method: 'GET',
    path: '/items',
    tags: ['items'],
    parameters: [
      createParameter({
        name: 'status',
        in: 'query',
        required: false,
        schema: createSchema({ type: 'ref', name: 'ItemStatus', ref: '#/components/schemas/ItemStatus' }),
      }),
    ],
    responses: [
      createResponse({
        statusCode: '200',
        content: [
          createContent({
            contentType: 'application/json',
            schema: createSchema({ type: 'ref', name: 'ItemsResponse', ref: '#/components/schemas/ItemsResponse' }),
          }),
        ],
      }),
    ],
  })

  const getOrdersOp = createOperation({
    operationId: 'getOrders',
    method: 'GET',
    path: '/orders',
    tags: ['orders'],
    parameters: [
      createParameter({
        name: 'status',
        in: 'query',
        required: false,
        schema: createSchema({ type: 'ref', name: 'OrderStatus', ref: '#/components/schemas/OrderStatus' }),
      }),
    ],
    responses: [
      createResponse({
        statusCode: '200',
        content: [
          createContent({
            contentType: 'application/json',
            schema: createSchema({ type: 'ref', name: 'OrdersResponse', ref: '#/components/schemas/OrdersResponse' }),
          }),
        ],
      }),
    ],
  })

  it('collects the schema names reachable from the parameters and responses of the given operations only', () => {
    expect(collectUsedSchemaNames([getItemsOp], schemas)).toStrictEqual(new Set(['ItemStatus', 'ItemsResponse']))
    expect(collectUsedSchemaNames([getItemsOp, getOrdersOp], schemas)).toStrictEqual(new Set(['ItemStatus', 'ItemsResponse', 'OrderStatus', 'OrdersResponse']))
  })

  it('follows transitive schema references', () => {
    const tagSchema = createSchema({ type: 'enum', name: 'Tag', enumValues: ['tech', 'health'] })
    const itemSchema = createSchema({
      type: 'object',
      name: 'Item',
      properties: [createProperty({ name: 'tag', required: false, schema: createSchema({ type: 'ref', name: 'Tag', ref: '#/components/schemas/Tag' }) })],
    })
    const responseSchema = createSchema({
      type: 'object',
      name: 'ItemDetail',
      properties: [createProperty({ name: 'item', required: false, schema: createSchema({ type: 'ref', name: 'Item', ref: '#/components/schemas/Item' }) })],
    })
    const detailOp = createOperation({
      operationId: 'getItemDetail',
      method: 'GET',
      path: '/items/{id}',
      tags: ['items'],
      parameters: [],
      responses: [
        createResponse({
          statusCode: '200',
          content: [
            createContent({
              contentType: 'application/json',
              schema: createSchema({ type: 'ref', name: 'ItemDetail', ref: '#/components/schemas/ItemDetail' }),
            }),
          ],
        }),
      ],
    })

    const result = collectUsedSchemaNames([detailOp], [tagSchema, itemSchema, responseSchema])

    expect(result).toStrictEqual(new Set(['ItemDetail', 'Item', 'Tag']))
  })

  it('collects schemas referenced in request body content', () => {
    const bodySchema = createSchema({ type: 'object', name: 'CreateItemBody', properties: [] })
    const createItemOp = createOperation({
      operationId: 'createItem',
      method: 'POST',
      path: '/items',
      tags: ['items'],
      parameters: [],
      requestBody: {
        required: true,
        content: [
          createContent({
            contentType: 'application/json',
            schema: createSchema({ type: 'ref', name: 'CreateItemBody', ref: '#/components/schemas/CreateItemBody' }),
          }),
        ],
      },
      responses: [],
    })

    const result = collectUsedSchemaNames([createItemOp], [bodySchema])

    expect(result).toStrictEqual(new Set(['CreateItemBody']))
  })
})
