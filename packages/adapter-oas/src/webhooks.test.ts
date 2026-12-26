import { ast } from '@kubb/kit'
import { expect, test } from 'vitest'
import { adapterOas } from './adapter.ts'

const ok = { '200': { description: 'ok' } }
const info = { title: 'Events', version: '1.0.0' }
const callback = { '{$request.body#/url}': { post: { responses: ok } } }

async function received(data: object, options: Parameters<typeof adapterOas>[0] = {}) {
  const { node } = await adapterOas({ validate: false, ...options }).parse({ type: 'data', data })
  return node.operations.filter(ast.operation.isReceived)
}

const withCallbacks = (callbacks: object, components: object = {}) => ({
  openapi: '3.0.3',
  info,
  paths: { '/pay': { post: { operationId: 'pay', callbacks, responses: ok } } },
  components,
})

test('reads one received operation per webhook method', async () => {
  const nodes = await received({
    openapi: '3.1.0',
    info,
    webhooks: { newPet: { post: { responses: ok }, put: { operationId: 'petReplaced', responses: ok } } },
  })

  expect(nodes.map(({ operationId, name, method }) => ({ operationId, name, method }))).toStrictEqual([
    { operationId: 'post_newPet', name: 'newPet', method: 'POST' },
    { operationId: 'petReplaced', name: 'newPet', method: 'PUT' },
  ])
})

test('reads a webhook behind a $ref to components.pathItems', async () => {
  const nodes = await received({
    openapi: '3.1.0',
    info,
    webhooks: { newPet: { $ref: '#/components/pathItems/NewPet' } },
    components: { pathItems: { NewPet: { post: { responses: ok } } } },
  })

  expect(nodes.map((node) => node.operationId)).toStrictEqual(['post_newPet'])
})

test('follows a chain of $refs to the webhook', async () => {
  const nodes = await received({
    openapi: '3.1.0',
    info,
    webhooks: { newPet: { $ref: '#/components/pathItems/Alias' } },
    components: { pathItems: { Alias: { $ref: '#/components/pathItems/NewPet' }, NewPet: { post: { responses: ok } } } },
  })

  expect(nodes.map((node) => node.operationId)).toStrictEqual(['post_newPet'])
})

test('throws for a webhook $ref that cannot be resolved', async () => {
  const document = { openapi: '3.1.0', info, webhooks: { newPet: { $ref: '#/components/pathItems/Missing' } } }

  await expect(received(document)).rejects.toThrow('Could not find a definition for #/components/pathItems/Missing.')
})

test('reads a callback with its URL expression and the operation that defines it', async () => {
  const [node] = await received(withCallbacks({ settled: callback }))

  expect(node).toMatchObject({
    operationId: 'pay_settled_post',
    name: 'settled',
    method: 'POST',
    address: '{$request.body#/url}',
    callback: { operationId: 'pay' },
  })
})

test('reads a callback behind a $ref to components.callbacks', async () => {
  const nodes = await received(withCallbacks({ settled: { $ref: '#/components/callbacks/Settled' } }, { callbacks: { Settled: callback } }))

  expect(nodes.map((node) => node.operationId)).toStrictEqual(['pay_settled_post'])
})

test('throws for a callback $ref that cannot be resolved', async () => {
  const document = withCallbacks({ settled: { $ref: '#/components/callbacks/Missing' } })

  await expect(received(document)).rejects.toThrow('Could not find a definition for #/components/callbacks/Missing.')
})

test('skips an extension inside a callback', async () => {
  const nodes = await received(withCallbacks({ settled: { 'x-internal': { note: 'not a path item' }, ...callback } }))

  expect(nodes).toHaveLength(1)
})

test('adds no received operation for a document without webhooks or callbacks', async () => {
  expect(await received(withCallbacks({}))).toStrictEqual([])
})

test('renames an id that an operation already uses', async () => {
  const nodes = await received({
    openapi: '3.1.0',
    info,
    paths: { '/pets': { post: { operationId: 'post_newPet', responses: ok } } },
    webhooks: { newPet: { post: { responses: ok } } },
  })

  expect(nodes.map((node) => node.operationId)).toStrictEqual(['post_newPet_2'])
})

test('lifts an inline enum of a webhook payload with `enums: root`', async () => {
  const schema = { type: 'object', properties: { status: { type: 'string', enum: ['sold'] } } }
  const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({
    type: 'data',
    data: { openapi: '3.1.0', info, webhooks: { newPet: { post: { requestBody: { content: { 'application/json': { schema } } }, responses: ok } } } },
  })

  expect(node.schemas).toMatchObject([{ type: 'enum' }])
})
