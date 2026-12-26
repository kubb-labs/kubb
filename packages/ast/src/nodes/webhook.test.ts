import { describe, expect, it } from 'vitest'
import { isCallbackNode } from '../guards.ts'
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

    expect(webhook).toMatchObject({ kind: 'Webhook', name: 'newPet', method: 'POST', tags: [], parameters: [], responses: [] })
    expect(webhook.requestBody?.kind).toBe('RequestBody')
  })

  it('tells a callback from a webhook', () => {
    const webhook = createWebhook({ operationId: 'post_newPet', name: 'newPet', method: 'POST' })
    const callback = createWebhook({ ...webhook, callback: { expression: '{$request.body#/callbackUrl}', operationId: 'subscribe' } })

    expect(isCallbackNode(webhook)).toBe(false)
    expect(isCallbackNode(callback)).toBe(true)
  })
})
