import { expect, test } from 'vitest'
import { isCallbackNode, isHttpOperationNode, isReceivedOperationNode } from '../guards.ts'
import { createOperation } from './operation.ts'

test('creates a received HTTP operation with a method and no path', () => {
  const node = createOperation({ direction: 'receive', operationId: 'post_newPet', name: 'newPet', method: 'POST' })

  expect(node).toMatchObject({ kind: 'Operation', direction: 'receive', protocol: 'http', method: 'POST', name: 'newPet' })
  expect(node.path).toBeUndefined()
  expect(isReceivedOperationNode(node)).toBe(true)
  expect(isCallbackNode(node)).toBe(false)
  // No path, so code that builds a request from `isOperation` never takes it.
  expect(isHttpOperationNode(node)).toBe(false)
})

test('narrows a callback to the operation that defines it', () => {
  const node = createOperation({
    direction: 'receive',
    operationId: 'pay_settled_post',
    name: 'settled',
    method: 'POST',
    address: '{$request.body#/callbackUrl}',
    callback: { operationId: 'pay' },
  })

  expect(isCallbackNode(node) && node.callback.operationId).toBe('pay')
})

test('creates a received message without an HTTP method, such as one from a queue', () => {
  const node = createOperation({ direction: 'receive', operationId: 'onUserSignedUp', name: 'userSignedUp', address: 'user/{userId}/signedup' })

  expect(node.protocol).toBeUndefined()
  expect(node.method).toBeUndefined()
  expect(isReceivedOperationNode(node)).toBe(true)
})

test('treats an operation without a direction as sent', () => {
  const node = createOperation({ operationId: 'getPet', method: 'GET', path: '/pets/{petId}' })

  expect(node.direction).toBeUndefined()
  expect(isReceivedOperationNode(node)).toBe(false)
  expect(isHttpOperationNode(node)).toBe(true)
})

test('keeps the protocol and bindings of an operation that is not HTTP', () => {
  const node = createOperation({
    direction: 'receive',
    operationId: 'onOrderPaid',
    protocol: 'kafka',
    address: 'orders.paid',
    bindings: { kafka: { groupId: 'billing' } },
  })

  expect(node).toMatchObject({ protocol: 'kafka', address: 'orders.paid', bindings: { kafka: { groupId: 'billing' } } })
  expect(isHttpOperationNode(node)).toBe(false)
})
