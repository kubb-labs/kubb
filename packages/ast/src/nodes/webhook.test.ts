import { describe, expect, it } from 'vitest'
import { isCallbackNode, isHttpWebhookNode } from '../guards.ts'
import { createSchema } from './schema.ts'
import { createWebhook } from './webhook.ts'

describe('createWebhook', () => {
  it('defaults tags, parameters and responses, and wraps the request body', () => {
    const webhook = createWebhook({
      operationId: 'post_newPet',
      name: 'newPet',
      method: 'POST',
      requestBody: { content: [{ kind: 'Content', contentType: 'application/json', schema: createSchema({ type: 'string' }) }] },
    })

    expect(webhook).toMatchObject({ kind: 'Webhook', name: 'newPet', protocol: 'http', method: 'POST', tags: [], parameters: [], responses: [] })
    expect(webhook.requestBody?.kind).toBe('RequestBody')
  })

  it('tells a callback from a webhook', () => {
    const webhook = createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST' })
    const callback = createWebhook({ ...webhook, address: '{$request.body#/callbackUrl}', callback: { operationId: 'subscribe' } })

    expect(isCallbackNode(webhook)).toBe(false)
    expect(isCallbackNode(callback)).toBe(true)
  })

  it('leaves the protocol off a message without an HTTP method', () => {
    const message = createWebhook({ operationId: 'onUserSignedUp', name: 'userSignedUp', address: 'user/signedup' })

    expect(message).not.toHaveProperty('protocol')
    expect(isHttpWebhookNode(message)).toBe(false)
    expect(isHttpWebhookNode(createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST' }))).toBe(true)
  })
})
