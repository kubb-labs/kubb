import { ast, type SchemaNode, type WebhookNode } from '@kubb/ast'
import { type Config, Driver, type Filter, Hookable, type KubbHooks, memoryStorage } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { expect, test, vi } from 'vitest'
import { addMacro, addTemplate } from './composables.ts'
import { defineExtension } from './defineExtension.ts'
import { defineTemplate } from './defineTemplate.ts'

const ref = (name: string) => ast.factory.createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
const body = (name: string) => ({ content: [ast.factory.createContent({ contentType: 'application/json', schema: ref(name) })] })

function adapter(messages: Array<WebhookNode> = []) {
  const schemas: Array<SchemaNode> = ['Pet', 'Event', 'Receipt'].map((name) =>
    ast.factory.createSchema({ type: 'object', name, properties: [], pointer: `#/components/schemas/${name}` }),
  )
  const operations = [ast.factory.createOperation({ operationId: 'pay', method: 'POST', path: '/pay', tags: ['pay'], requestBody: body('Pet') })]
  const webhooks = [
    ast.factory.createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST', tags: ['events'], requestBody: body('Event') }),
    ast.factory.createWebhook({
      operationId: 'pay_settled_post',
      name: 'settled',
      method: 'POST',
      tags: ['pay'],
      requestBody: body('Receipt'),
      address: '{$request.body#/callbackUrl}',
      callback: { operationId: 'pay' },
    }),
  ]
  return createMockedAdapter({ parse: async () => ast.factory.createInput({ schemas, operations, webhooks: [...webhooks, ...messages] }) })
}

async function build({ include, webhooks = true, messages }: { include?: Array<Filter>; webhooks?: boolean; messages?: Array<WebhookNode> } = {}) {
  const log: Array<string> = []
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-webhooks' },
    setup(options) {
      addMacro({ name: 'rename', webhook: (node: WebhookNode) => ({ ...node, description: 'macro' }) })
      addTemplate(
        defineTemplate({
          kind: 'Schema',
          render(node) {
            log.push(`schema:${node.name}`)
            return null
          },
        }),
      )
      if (webhooks) {
        addTemplate(
          defineTemplate({
            kind: 'Webhook',
            render(node, ctx) {
              log.push(`webhook:${node.operationId}:${node.description}`)
              return [ast.factory.createFile({ ...ctx.file(node), sources: [] })]
            },
          }),
        )
      }
      return { ...options, output: { path: 'webhooks' }, ...(include && { include }) }
    },
  })()
  const config: Config = {
    root: '.',
    input: './petStore.yaml',
    output: { path: './gen' },
    parsers: [],
    adapter: adapter(messages),
    plugins: [plugin],
    storage: memoryStorage(),
  }
  const hooks = new Hookable<KubbHooks>()
  const onWebhook = vi.fn()
  hooks.hook('kubb:generate:webhook', onWebhook)
  const driver = new Driver(config, { hooks })
  await driver.setup()
  const { diagnostics } = await driver.run()

  return { log, onWebhook, errors: diagnostics.filter(({ severity }) => severity === 'error'), files: driver.fileManager.files.map((file) => file.path).sort() }
}

test('runs a Webhook template for each webhook and callback, after the macros', async () => {
  const { log, onWebhook, errors, files } = await build()

  expect(errors).toStrictEqual([])
  expect(log).toStrictEqual(['schema:Pet', 'schema:Event', 'schema:Receipt', 'webhook:post_newPet:macro', 'webhook:pay_settled_post:macro'])
  expect(files.map((path) => path.split('/').at(-1))).toStrictEqual(['paySettledPost.ts', 'postNewPet.ts'])
  expect(onWebhook).toHaveBeenCalledTimes(2)
})

test('filters webhooks like operations, and keeps the schemas the kept ones use', async () => {
  const byTag = await build({ include: [{ type: 'tag', pattern: '^pay$' }] })
  const byPath = await build({ include: [{ type: 'path', pattern: '^/pay$' }] })

  expect(byTag.log).toStrictEqual(['schema:Pet', 'schema:Receipt', 'webhook:pay_settled_post:macro'])
  // A webhook has no path, so a `path` rule leaves it out.
  expect(byPath.log).toStrictEqual(['schema:Pet'])
})

test('leaves webhook payloads out of an operation include for a plugin without a Webhook template', async () => {
  const { log } = await build({ include: [{ type: 'tag', pattern: '^pay$' }], webhooks: false })

  expect(log).toStrictEqual(['schema:Pet'])
})

test('runs a message without an HTTP method, such as one from a queue, through the same templates and filters', async () => {
  const messages = [
    ast.factory.createWebhook({
      operationId: 'onUserSignedUp',
      name: 'userSignedUp',
      address: 'user/{userId}/signedup',
      tags: ['users'],
      requestBody: body('Event'),
    }),
  ]
  const all = await build({ messages })
  const byTag = await build({ messages, include: [{ type: 'tag', pattern: '^users$' }] })
  const byMethod = await build({ messages, include: [{ type: 'method', pattern: 'POST' }] })

  expect(all.errors).toStrictEqual([])
  expect(all.files.map((path) => path.split('/').at(-1))).toContain('onUserSignedUp.ts')
  expect(byTag.log).toStrictEqual(['schema:Event', 'webhook:onUserSignedUp:macro'])
  // It has no method, so a `method` rule leaves it out.
  expect(byMethod.log).not.toContain('webhook:onUserSignedUp:macro')
})
