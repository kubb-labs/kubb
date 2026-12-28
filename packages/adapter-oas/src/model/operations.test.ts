import { createRefs } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import { SCHEMA_REF_PREFIX } from '../constants.ts'
import type { Document } from '../types.ts'
import { getOperationId, getOperations, type Operation } from './operations.ts'

function listOperations(document: Document) {
  const operations = getOperations(document, createRefs({ document, schemaPrefix: SCHEMA_REF_PREFIX }))
  return operations.map(({ path, method, schema }) => ({ path, method, operationId: schema.operationId }))
}

const responses = { '200': { description: 'OK' } }

describe('getOperationId', () => {
  it.each([
    { label: 'the declared operationId', operationId: 'listPets', path: '/pets', method: 'get', expected: 'listPets' },
    { label: 'the method and path without one', operationId: undefined, path: '/pets', method: 'get', expected: 'get_pets' },
    { label: 'the method and path for an empty one', operationId: '', path: '/pets', method: 'post', expected: 'post_pets' },
    { label: 'the method and path for a non-string one', operationId: 42, path: '/pets', method: 'get', expected: 'get_pets' },
    { label: 'a slugified, lowercased path', operationId: undefined, path: '/Pets/{petId}/Photos', method: 'put', expected: 'put_pets-petid-photos' },
    { label: 'collapsed separators', operationId: undefined, path: '/a//b--c/', method: 'get', expected: 'get_a-b-c' },
  ])('returns $label', ({ operationId, path, method, expected }) => {
    const operation = { path, method, schema: { operationId, responses }, pathItem: {} } as unknown as Operation

    expect(getOperationId(operation)).toBe(expected)
  })
})

describe('getOperations', () => {
  it('resolves a $ref to components.pathItems into its operations', () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Test', version: '1.0.0' },
      paths: { '/things': { $ref: '#/components/pathItems/Things' } },
      components: {
        pathItems: {
          Things: {
            get: { operationId: 'listThings', responses },
            post: { operationId: 'createThing', responses },
          },
        },
      },
    } as unknown as Document

    const operations = listOperations(document)

    expect(operations).toStrictEqual([
      { path: '/things', method: 'get', operationId: 'listThings' },
      { path: '/things', method: 'post', operationId: 'createThing' },
    ])
  })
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
