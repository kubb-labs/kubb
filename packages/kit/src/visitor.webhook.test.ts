import { ast, type ReceivedOperationNode } from '@kubb/ast'
import { type Config, Driver, type Filter, Hookable, type KubbHooks, memoryStorage } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { expect, test } from 'vitest'
import { addTemplate } from './composables.ts'
import { defineExtension } from './defineExtension.ts'
import { defineTemplate } from './defineTemplate.ts'

const sent = ast.factory.createOperation({ operationId: 'pay', method: 'POST', path: '/pay', tags: ['pay'] })
const webhook = ast.factory.createOperation({ direction: 'receive', operationId: 'post_newPet', name: 'newPet', method: 'POST', tags: ['events'] })
const callback = ast.factory.createOperation({
  direction: 'receive',
  operationId: 'pay_settled_post',
  name: 'settled',
  method: 'POST',
  tags: ['pay'],
  callback: { operationId: 'pay' },
})

/** Runs a build with one `Operation` template per direction and one `Operations` template, and returns what each rendered. */
async function build({ include, messages = [] }: { include?: Array<Filter>; messages?: Array<ReceivedOperationNode> } = {}) {
  const log: Array<string> = []
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-webhooks' },
    setup() {
      addTemplate(defineTemplate({ kind: 'Operation', render: (node) => void log.push(`send:${node.operationId}`) }))
      addTemplate(defineTemplate({ kind: 'Operation', direction: ['receive'], render: (node) => void log.push(`receive:${node.operationId}`) }))
      addTemplate(
        defineTemplate({ kind: 'Operations', render: (node) => void log.push(`all:${node.operations.map((operation) => operation.operationId).join(',')}`) }),
      )
      return { output: { path: 'webhooks' }, ...(include && { include }) }
    },
  })()
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    adapter: createMockedAdapter({ parse: async () => ast.factory.createInput({ operations: [sent, webhook, callback, ...messages] }) }),
    plugins: [plugin],
    storage: memoryStorage(),
  }
  const driver = new Driver(config, { hooks: new Hookable<KubbHooks>() })
  await driver.setup()
  await driver.run()

  return log
}

test('gives received operations only to a template that asks for them, and never to the Operations template', async () => {
  expect(await build()).toStrictEqual(['send:pay', 'receive:post_newPet', 'receive:pay_settled_post', 'all:pay'])
})

test('filters received operations by tag like sent ones', async () => {
  const log = await build({ include: [{ type: 'tag', pattern: '^events$' }] })

  expect(log).toStrictEqual(['receive:post_newPet', 'all:'])
})

test('leaves received operations out of a path filter, since they have no path', async () => {
  const log = await build({ include: [{ type: 'path', pattern: '^/pay$' }] })

  expect(log).toStrictEqual(['send:pay', 'all:pay'])
})

test('renders a message without an HTTP method, such as one from a queue', async () => {
  const message = ast.factory.createOperation({ direction: 'receive', operationId: 'onUserSignedUp', address: 'user/signedup' })

  expect(await build({ messages: [message] })).toContain('receive:onUserSignedUp')
})
