import { expect, test } from 'vitest'
import { isCallbackNode, isHttpOperationNode, isReceivedOperationNode } from '../guards.ts'
import { createOperation } from './operation.ts'

test('creates a received HTTP operation with a method and no path', () => {
  const node = createOperation({ direction: 'receive', operationId: 'post_newPet', name: 'newPet', method: 'POST' })

  expect(node).toMatchObject({ kind: 'Operation', direction: 'receive', protocol: 'http', method: 'POST' })
  expect(isReceivedOperationNode(node)).toBe(true)
  expect(isHttpOperationNode(node)).toBe(false)
})

test('tells a callback from a webhook', () => {
  const webhook = createOperation({ direction: 'receive', operationId: 'post_newPet', method: 'POST' })
  const callback = createOperation({ direction: 'receive', operationId: 'pay_settled_post', method: 'POST', callback: { operationId: 'pay' } })

  expect(isCallbackNode(webhook)).toBe(false)
  expect(isCallbackNode(callback)).toBe(true)
})

test('treats an operation without a direction as sent', () => {
  const node = createOperation({ operationId: 'getPet', method: 'GET', path: '/pets/{petId}' })

  expect(isReceivedOperationNode(node)).toBe(false)
  expect(isHttpOperationNode(node)).toBe(true)
})

test('keeps the protocol and bindings of an operation that is not HTTP', () => {
  const node = createOperation({ direction: 'receive', operationId: 'onOrderPaid', protocol: 'kafka', bindings: { kafka: { groupId: 'billing' } } })

  expect(node).toMatchObject({ protocol: 'kafka', bindings: { kafka: { groupId: 'billing' } } })
  expect(node.method).toBeUndefined()
})
