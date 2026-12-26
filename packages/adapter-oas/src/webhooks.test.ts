import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { adapterOas } from './adapter.ts'

const event = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } as const
const body = (schema: object) => ({ required: true, content: { 'application/json': { schema } } })
const ok = { '200': { description: 'ok' } }

async function parse(data: object, options: Parameters<typeof adapterOas>[0] = {}) {
  const { node } = await adapterOas({ validate: false, ...options }).parse({ type: 'data', data } as never)
  return node
}

const withCallbacks = {
  openapi: '3.0.3',
  info: { title: 'Payments', version: '1.0.0' },
  paths: {
    '/payments': {
      post: {
        operationId: 'createPayment',
        callbacks: {
          settled: {
            '{$request.body#/callbackUrl}': {
              post: { requestBody: body({ $ref: '#/components/schemas/Event' }), responses: { '204': { description: 'received' } } },
            },
          },
          shared: { $ref: '#/components/callbacks/Refunded' },
        },
        responses: { '201': { description: 'created' } },
      },
    },
  },
  components: {
    schemas: { Event: event },
    callbacks: {
      Refunded: { 'https://example.com/refunded': { put: { operationId: 'onRefunded', requestBody: body(event), responses: ok } } },
    },
  },
}

// Received operations follow the sent ones in `operations`.
const received = (node: ast.InputNode) => node.operations.filter(ast.http.isReceived)
const sent = (node: ast.InputNode) => node.operations.filter((operation) => !ast.http.isReceived(operation))

describe('webhooks', () => {
  it('reads one node per webhook method from a document without paths', async () => {
    const node = await parse({
      openapi: '3.1.0',
      info: { title: 'Events', version: '1.0.0' },
      webhooks: {
        newPet: {
          parameters: [{ name: 'X-Signature', in: 'header', required: true, schema: { type: 'string' } }],
          post: { summary: 'A pet was added', tags: ['pets'], requestBody: body({ $ref: '#/components/schemas/Event' }), responses: ok },
          put: { operationId: 'petReplaced', responses: ok },
        },
      },
      components: { schemas: { Event: event } },
    })

    expect(received(node).map(({ kind, operationId, name, method, pointer }) => ({ kind, operationId, name, method, pointer }))).toStrictEqual([
      { kind: 'Operation', operationId: 'post_newPet', name: 'newPet', method: 'POST', pointer: '#/webhooks/newPet/post' },
      { kind: 'Operation', operationId: 'petReplaced', name: 'newPet', method: 'PUT', pointer: '#/webhooks/newPet/put' },
    ])

    const [newPet] = received(node)
    expect(newPet).toMatchObject({ summary: 'A pet was added', tags: ['pets'] })
    expect(newPet).toMatchObject({ protocol: 'http' })
    expect(newPet!.callback).toBeUndefined()
    expect(newPet).not.toHaveProperty('address')
    expect(newPet!.parameters.map(({ name, in: location, required }) => ({ name, in: location, required }))).toStrictEqual([
      { name: 'X-Signature', in: 'header', required: true },
    ])
    expect(newPet!.requestBody).toMatchObject({ required: true, content: [{ contentType: 'application/json', schema: { type: 'ref', name: 'Event' } }] })
    expect(newPet!.responses.map((response) => response.statusCode)).toStrictEqual(['200'])
  })

  it('reads a webhook behind a $ref to components.pathItems like an inline one', async () => {
    const item = { post: { requestBody: body(event), responses: ok } }
    const document = (webhook: object) => ({
      openapi: '3.1.0',
      info: { title: 'Events', version: '1.0.0' },
      webhooks: { newPet: webhook },
      components: { pathItems: { NewPet: item } },
    })

    const referenced = await parse(document({ $ref: '#/components/pathItems/NewPet' }))

    expect(received(referenced)).toStrictEqual(received(await parse(document(item))))
    expect(received(referenced)).toHaveLength(1)
  })

  it('throws for a $ref that cannot be resolved', async () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Events', version: '1.0.0' },
      webhooks: { newPet: { $ref: '#/components/pathItems/Missing' } },
    }

    await expect(parse(document)).rejects.toThrow('Could not find a definition for #/components/pathItems/Missing.')
  })

  it('adds no received operation for a document without webhooks or callbacks', async () => {
    const { callbacks: _callbacks, ...post } = withCallbacks.paths['/payments'].post
    const node = await parse({ ...withCallbacks, paths: { '/payments': { post } } })

    expect(received(node)).toStrictEqual([])
    expect(sent(node).map((operation) => operation.operationId)).toStrictEqual(['createPayment'])
  })

  it('lifts an inline enum of a webhook payload with `enums: root`', async () => {
    const node = await parse(
      {
        openapi: '3.1.0',
        info: { title: 'Events', version: '1.0.0' },
        webhooks: { newPet: { post: { requestBody: body({ type: 'object', properties: { status: { type: 'string', enum: ['sold'] } } }), responses: ok } } },
      },
      { enums: 'root' },
    )

    const [promoted] = node.schemas
    expect(promoted).toMatchObject({ type: 'enum' })
    expect(ast.graph.getUsedNames(received(node), node.schemas)).toStrictEqual(new Set([promoted!.name]))
  })
})

describe('names that start with x-', () => {
  it('keeps a webhook and a callback named like an extension, and skips an extension inside a callback', async () => {
    const node = await parse({
      openapi: '3.1.0',
      info: { title: 'Events', version: '1.0.0' },
      paths: {
        '/pay': {
          post: {
            operationId: 'pay',
            callbacks: {
              'x-settled': { 'x-internal': { note: 'not a path item' }, '{$request.body#/url}': { post: { requestBody: body(event), responses: ok } } },
            },
            responses: ok,
          },
        },
      },
      webhooks: { 'x-new-pet': { post: { requestBody: body(event), responses: ok } } },
    })

    expect(received(node).map(({ name, address }) => ({ name, address }))).toStrictEqual([
      { name: 'x-new-pet', address: undefined },
      { name: 'x-settled', address: '{$request.body#/url}' },
    ])
  })
})

describe('callbacks', () => {
  it('reads one node per callback method, with its expression and the operation that defines it', async () => {
    const node = await parse(withCallbacks)

    expect(sent(node).map((operation) => operation.operationId)).toStrictEqual(['createPayment'])
    expect(
      received(node).map(({ operationId, name, method, address, callback, pointer }) => ({ operationId, name, method, address, callback, pointer })),
    ).toStrictEqual([
      {
        operationId: 'createPayment_settled_post',
        name: 'settled',
        method: 'POST',
        address: '{$request.body#/callbackUrl}',
        callback: { operationId: 'createPayment' },
        pointer: '#/paths/~1payments/post/callbacks/settled/{$request.body#~1callbackUrl}/post',
      },
      {
        operationId: 'onRefunded',
        name: 'shared',
        method: 'PUT',
        address: 'https://example.com/refunded',
        callback: { operationId: 'createPayment' },
        pointer: '#/paths/~1payments/post/callbacks/shared/https:~1~1example.com~1refunded/put',
      },
    ])
    expect(received(node).every(ast.http.isCallback)).toBe(true)
    expect(received(node)[0]!.requestBody?.content?.[0]?.schema).toMatchObject({ type: 'ref', name: 'Event' })
  })

  it('reads a callback behind a $ref to components.callbacks like an inline one', async () => {
    const { post } = withCallbacks.paths['/payments']
    const inline = {
      ...withCallbacks,
      paths: { '/payments': { post: { ...post, callbacks: { ...post.callbacks, shared: withCallbacks.components.callbacks.Refunded } } } },
    }

    expect(received(await parse(withCallbacks))).toStrictEqual(received(await parse(inline)))
  })

  it('throws for a $ref that cannot be resolved', async () => {
    const { post } = withCallbacks.paths['/payments']
    const document = { ...withCallbacks, paths: { '/payments': { post: { ...post, callbacks: { settled: { $ref: '#/components/callbacks/Missing' } } } } } }

    await expect(parse(document)).rejects.toThrow('Could not find a definition for #/components/callbacks/Missing.')
  })

  it('renames an id that an operation or an earlier webhook already uses', async () => {
    const node = await parse({
      openapi: '3.1.0',
      info: { title: 'Events', version: '1.0.0' },
      paths: { '/pets': { post: { operationId: 'post_newPet', responses: ok } } },
      webhooks: { newPet: { post: { responses: ok } }, 'new-pet': { post: { operationId: 'post_newPet', responses: ok } } },
    })

    expect(sent(node).map((operation) => operation.operationId)).toStrictEqual(['post_newPet'])
    expect(received(node).map((webhook) => webhook.operationId)).toStrictEqual(['post_newPet_2', 'post_newPet_3'])
  })
})
