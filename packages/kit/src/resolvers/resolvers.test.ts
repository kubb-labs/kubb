import { ast } from '@kubb/ast'
import { createResolver, type Resolver } from '../resolver/resolver.ts'
import { describe, expect, it } from 'vitest'
import { casing } from '../index.ts'
import { resolverCasedFile } from './resolverCasedFile.ts'
import { resolverOperationParams } from './resolverOperationParams.ts'
import { resolverOperationResponse } from './resolverOperationResponse.ts'

type PartsResolver = Resolver & typeof resolverOperationParams & typeof resolverOperationResponse

const node = ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets' })

function createPartsResolver(): PartsResolver {
  return createResolver<{ name: 'plugin-parts'; options: {}; resolvedOptions: {}; resolver: PartsResolver }>({
    pluginName: 'plugin-parts',
    name: (name) => casing.pascal(name),
    ...resolverOperationParams,
    ...resolverOperationResponse,
    ...resolverCasedFile(casing.pascal),
  })
}

describe('resolver parts', () => {
  it('names params and responses through the plugin casing', () => {
    const resolver = createPartsResolver()

    expect(resolver.param.query(node)).toBe('ListPetsQuery')
    expect(resolver.response.status(node, '200')).toBe('ListPetsStatus200')
    expect(resolver.response.headers(node, '200')).toBe('ListPetsStatus200Headers')
    expect(resolver.response.body(node)).toBe('ListPetsBody')
  })

  it('suffixes a name that another declaration already took', () => {
    const resolver = createPartsResolver()
    resolver.reserveNames(['ListPetsQuery'])

    expect(resolver.param.query(node)).toBe('ListPetsQuery2')
  })

  it('keeps the base names of one name with different extensions apart', () => {
    const resolver = createPartsResolver()
    const path = (extname: '.ts' | '.json') => resolver.file({ name: 'pet.petId', extname, root: '/src', output: { path: 'types', mode: 'directory' } }).path

    expect([path('.ts'), path('.json'), path('.ts')]).toStrictEqual(['/src/types/pet/PetId.ts', '/src/types/pet/PetId.json', '/src/types/pet/PetId.ts'])
  })
})
