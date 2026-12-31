import { createResolver } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { casing } from '../index.ts'
import { resolverCasedFile } from './resolver-cased-file.ts'

describe('resolverCasedFile', () => {
  it('keeps the base names of one name with different extensions apart', () => {
    const resolver = createResolver({
      pluginName: 'plugin-parts',
      name: (name) => casing.pascal(name),
      ...resolverCasedFile(casing.pascal),
    })
    const path = (extname: '.ts' | '.json') => resolver.file({ name: 'pet.petId', extname, root: '/src', output: { path: 'types', mode: 'directory' } }).path

    expect([path('.ts'), path('.json'), path('.ts')]).toStrictEqual(['/src/types/pet/PetId.ts', '/src/types/pet/PetId.json', '/src/types/pet/PetId.ts'])
  })
})
