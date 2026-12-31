import { ast } from '@kubb/ast'
import { createResolver, type Resolver } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { casing } from '../index.ts'
import { resolverOperationParams } from './resolver-operation-params.ts'

type ParamsResolver = Resolver & typeof resolverOperationParams

const node = ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets' })

function createParamsResolver(): ParamsResolver {
  return createResolver<{ name: 'plugin-parts'; options: {}; resolvedOptions: {}; resolver: ParamsResolver }>({
    pluginName: 'plugin-parts',
    name: (name) => casing.pascal(name),
    ...resolverOperationParams,
  })
}

describe('resolverOperationParams', () => {
  it('names params through the plugin casing', () => {
    const resolver = createParamsResolver()

    expect(resolver.param.query(node)).toBe('ListPetsQuery')
  })

  it('suffixes a name that another declaration already took', () => {
    const resolver = createParamsResolver()
    resolver.reserveNames(['ListPetsQuery'])

    expect(resolver.param.query(node)).toBe('ListPetsQuery2')
  })
})
