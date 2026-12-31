import { ast } from '@kubb/ast'
import { createResolver, type Resolver } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { casing } from '../index.ts'
import { resolverOperationResponse } from './resolver-operation-response.ts'

type ResponseResolver = Resolver & typeof resolverOperationResponse

const node = ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets' })

describe('resolverOperationResponse', () => {
  it('names responses through the plugin casing', () => {
    const resolver = createResolver<{ name: 'plugin-parts'; options: {}; resolvedOptions: {}; resolver: ResponseResolver }>({
      pluginName: 'plugin-parts',
      name: (name) => casing.pascal(name),
      ...resolverOperationResponse,
    })

    expect(resolver.response.status(node, '200')).toBe('ListPetsStatus200')
    expect(resolver.response.headers(node, '200')).toBe('ListPetsStatus200Headers')
    expect(resolver.response.body(node)).toBe('ListPetsBody')
  })
})
