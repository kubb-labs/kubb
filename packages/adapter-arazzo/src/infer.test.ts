import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { inferExprSchema, inlineResolvedSchema, walkSchemaPointer } from './infer.ts'

describe('inferExprSchema & pointer walking', () => {
  it('unescapes RFC 6901 tokens (~1 and ~0), indexes tuples, and handles nullable unions', () => {
    const root = ast.factory.createSchema({
      type: 'object',
      properties: [
        ast.factory.createProperty({
          name: 'a/b~c',
          required: true,
          schema: ast.factory.createSchema({
            type: 'tuple',
            items: [ast.factory.createSchema({ type: 'integer' }), ast.factory.createSchema({ type: 'string' })],
            rest: ast.factory.createSchema({ type: 'boolean' }),
          }),
        }),
        ast.factory.createProperty({
          name: 'order',
          required: true,
          schema: ast.factory.createSchema({
            type: 'union',
            members: [
              ast.factory.createSchema({ type: 'null' }),
              ast.factory.createSchema({
                type: 'object',
                properties: [
                  ast.factory.createProperty({ name: 'id', required: true, schema: ast.factory.createSchema({ type: 'string' }) }),
                  ast.factory.createProperty({
                    name: 'tags',
                    required: false,
                    schema: ast.factory.createSchema({ type: 'tuple', items: [ast.factory.createSchema({ type: 'string' })] }),
                  }),
                  ast.factory.createProperty({ name: 'state', required: true, schema: ast.factory.createSchema({ type: 'enum', enumValues: ['A', 'B'] }) }),
                ],
              }),
              ast.factory.createSchema({
                type: 'object',
                properties: [
                  ast.factory.createProperty({ name: 'id', required: true, schema: ast.factory.createSchema({ type: 'string' }) }),
                  ast.factory.createProperty({
                    name: 'tags',
                    required: false,
                    schema: ast.factory.createSchema({ type: 'tuple', items: [ast.factory.createSchema({ type: 'integer' })] }),
                  }),
                  ast.factory.createProperty({ name: 'state', required: true, schema: ast.factory.createSchema({ type: 'enum', enumValues: ['A', 'B'] }) }),
                ],
              }),
            ],
          }),
        }),
      ],
    })

    expect(walkSchemaPointer(root, '#/a~1b~0c/0')).toMatchObject({ type: 'integer' })
    expect(walkSchemaPointer(root, '#/a~1b~0c/2')).toMatchObject({ type: 'boolean' })
    expect(inlineResolvedSchema(root)).toMatchObject({ type: 'object', name: null })
    expect(walkSchemaPointer(root, '#/order/id')).toMatchObject({ type: 'string', nullable: true })
    expect(walkSchemaPointer(root, '#/order/state')).toMatchObject({ type: 'enum', nullable: true })
    expect(walkSchemaPointer(root, '#/order/tags')).toMatchObject({ type: 'union', nullable: true })
    expect(walkSchemaPointer(root, '#/order/missing', 'any')).toMatchObject({ type: 'any' })
  })

  it('infers declared response headers, $inputs dot-paths, $statusCode, templates, and $steps nested outputs', () => {
    const etagHeader = ast.factory.createParameter({ name: 'ETag', in: 'header', schema: ast.factory.createSchema({ type: 'uuid' }) })
    const op = ast.factory.createOperation({
      operationId: 'getOrder',
      method: 'GET',
      path: '/orders/{id}',
      responses: [
        ast.factory.createResponse({
          statusCode: '200',
          headers: [etagHeader],
          schema: ast.factory.createSchema({
            type: 'object',
            properties: [ast.factory.createProperty({ name: 'orderId', required: true, schema: ast.factory.createSchema({ type: 'string' }) })],
          }),
        }),
      ],
    })
    const inputSchema = ast.factory.createSchema({
      type: 'object',
      properties: [
        ast.factory.createProperty({
          name: 'filter',
          required: true,
          schema: ast.factory.createSchema({
            type: 'object',
            properties: [ast.factory.createProperty({ name: 'limit', required: true, schema: ast.factory.createSchema({ type: 'integer' }) })],
          }),
        }),
      ],
    })

    const stepOutputMap = new Map([
      [
        's1',
        new Map<string, ast.SchemaNode>([
          [
            'payload',
            ast.factory.createSchema({
              type: 'object',
              properties: [ast.factory.createProperty({ name: 'code', required: true, schema: ast.factory.createSchema({ type: 'boolean' }) })],
            }),
          ],
        ]),
      ],
    ])

    expect(inferExprSchema({ expr: '$response.header.etag', stepOutputMap, currentOp: op })).toMatchObject({ type: 'uuid' })
    expect(inferExprSchema({ expr: '$response.header.x-other', stepOutputMap, currentOp: op })).toMatchObject({ type: 'string' })
    expect(inferExprSchema({ expr: '$response.body', stepOutputMap, currentOp: op })).toMatchObject({ type: 'object' })
    expect(inferExprSchema({ expr: '$response.body#', stepOutputMap, currentOp: op })).toMatchObject({ type: 'object' })
    expect(inferExprSchema({ expr: '$response.body.orderId', stepOutputMap, currentOp: op })).toMatchObject({ type: 'string' })
    expect(inferExprSchema({ expr: '{$inputs.filter.limit}', stepOutputMap, inputSchema })).toMatchObject({ type: 'integer' })
    expect(inferExprSchema({ expr: '$inputs.filter.limit', stepOutputMap, inputSchema })).toMatchObject({ type: 'integer' })
    expect(inferExprSchema({ expr: '$inputs.filter#/limit', stepOutputMap, inputSchema })).toMatchObject({ type: 'integer' })
    expect(inferExprSchema({ expr: '$inputs#/filter/limit', stepOutputMap, inputSchema })).toMatchObject({ type: 'integer' })
    expect(inferExprSchema({ expr: '$steps.s1.outputs.payload.code', stepOutputMap })).toMatchObject({ type: 'boolean' })
    expect(inferExprSchema({ expr: '$steps.s1.outputs.payload#/code', stepOutputMap })).toMatchObject({ type: 'boolean' })
    expect(
      inferExprSchema({
        expr: '$outputs.payload#/code',
        stepOutputMap,
        currentSubWfOutputs: stepOutputMap.get('s1'),
      }),
    ).toMatchObject({ type: 'boolean' })
    expect(inferExprSchema({ expr: '$statusCode', stepOutputMap })).toMatchObject({ type: 'integer' })
    expect(inferExprSchema({ expr: '{$inputs.prefix}-key', stepOutputMap })).toMatchObject({ type: 'string' })
    expect(inferExprSchema({ expr: '$unknown.expr', stepOutputMap, unknownType: 'void' })).toMatchObject({ type: 'void' })

    const multiContentOp = ast.factory.createOperation({
      operationId: 'multiResp',
      method: 'POST',
      path: '/multi',
      responses: [
        ast.factory.createResponse({
          statusCode: '200',
          content: [ast.factory.createContent({ contentType: '', schema: ast.factory.createSchema({ type: 'void' }) })],
        }),
        ast.factory.createResponse({
          statusCode: '201',
          content: [
            ast.factory.createContent({ contentType: 'text/plain', schema: ast.factory.createSchema({ type: 'string' }) }),
            ast.factory.createContent({ contentType: 'application/json', schema: ast.factory.createSchema({ type: 'integer' }) }),
          ],
        }),
      ],
    })
    expect(inferExprSchema({ expr: '$response.body', stepOutputMap, currentOp: multiContentOp })).toMatchObject({ type: 'integer' })
  })

  it('guards against cyclic schemas while keeping shared DAG sibling refs intact in inlineResolvedSchema', () => {
    const sharedAddress = ast.factory.createSchema({
      type: 'object',
      name: 'Address',
      properties: [ast.factory.createProperty({ name: 'city', required: true, schema: ast.factory.createSchema({ type: 'string' }) })],
    })
    const cyclicNode: ast.ObjectSchemaNode = ast.factory.createSchema({
      type: 'object',
      name: 'TreeNode',
      properties: [],
    })
    cyclicNode.properties.push(
      ast.factory.createProperty({
        name: 'next',
        required: false,
        schema: ast.factory.createSchema({ type: 'ref', ref: '#/components/schemas/TreeNode', schema: cyclicNode }),
      }),
      ast.factory.createProperty({
        name: 'billing',
        required: true,
        schema: ast.factory.createSchema({ type: 'ref', ref: '#/components/schemas/Address', schema: sharedAddress }),
      }),
      ast.factory.createProperty({
        name: 'shipping',
        required: true,
        schema: ast.factory.createSchema({ type: 'ref', ref: '#/components/schemas/Address', schema: sharedAddress }),
      }),
    )

    const inlined = ast.schema.narrow(inlineResolvedSchema(cyclicNode), 'object')!
    expect(inlined.name).toBeNull()
    expect(inlined.properties.find((p) => p.name === 'next')?.schema.type).toBe('unknown')
    expect(inlined.properties.find((p) => p.name === 'billing')?.schema.type).toBe('object')
    expect(inlined.properties.find((p) => p.name === 'shipping')?.schema.type).toBe('object')
  })
})
