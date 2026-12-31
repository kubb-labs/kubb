import { createRefs } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import { SCHEMA_REF_PREFIX } from '../schema/components.ts'
import type { Document } from '../document/document.ts'
import { getOperationId, getOperations, type Operation } from './operations.ts'

function listOperations(document: Document) {
  const operations = getOperations(document, createRefs({ document, schemaPrefix: SCHEMA_REF_PREFIX }))
  return operations.map(({ path, method, schema }) => ({ path, method, operationId: schema.operationId }))
}

const responses = { '200': { description: 'OK' } }

describe('getOperationId', () => {
  it.each([
    { label: 'the method and path for an empty one', operationId: '', path: '/pets', method: 'post', expected: 'post_pets' },
    { label: 'a slugified, lowercased path', operationId: undefined, path: '/Pets/{petId}/Photos', method: 'put', expected: 'put_pets-petid-photos' },
  ])('returns $label', ({ operationId, path, method, expected }) => {
    const operation = { path, method, schema: { operationId, responses }, pathItem: {} } as unknown as Operation

    expect(getOperationId(operation)).toBe(expected)
  })
})

describe('getOperations', () => {
  it('lists fixed methods before additional ones and skips entries that are no operation', () => {
    const document = {
      openapi: '3.2.0',
      info: { title: 'Test', version: '1.0.0' },
      paths: {
        'x-internal': { get: { operationId: 'internal', responses } },
        '/things': {
          summary: 'Things',
          additionalOperations: { COPY: { operationId: 'copyThing', responses }, POST: { operationId: 'wrongPlace', responses } },
          get: { operationId: 'listThings', responses },
          post: null,
        },
      },
    } as unknown as Document

    expect(listOperations(document)).toStrictEqual([
      { path: '/things', method: 'get', operationId: 'listThings' },
      { path: '/things', method: 'COPY', operationId: 'copyThing' },
    ])
  })
})
