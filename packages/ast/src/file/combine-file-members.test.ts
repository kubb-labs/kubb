import { describe, expect, it } from 'vitest'
import { createText } from '../nodes/code.ts'
import { createExport, createImport, createSource } from '../nodes/file.ts'
import { combineExports, combineImports, combineSources } from './combine-file-members.ts'

describe('combineSources', () => {
  it('deduplicates by reference when name is absent', () => {
    const src = createSource({ nodes: [createText('const x = 1')] })
    const result = combineSources([src, src])

    expect(result).toHaveLength(1)
  })

  it('keeps unnamed sources with the same text when they are different nodes', () => {
    const result = combineSources([createSource({ nodes: [createText('Deprecated.')] }), createSource({ nodes: [createText('Deprecated.')] })])

    expect(result).toHaveLength(2)
  })

  it('treats sources with the same name but different space as distinct', () => {
    const a = createSource({ name: 'Pet', nodes: [createText('export type Pet = {}')], space: 'type' })
    const b = createSource({ name: 'Pet', nodes: [createText('export type Pet = {}')], space: 'value' })

    expect(combineSources([a, b])).toHaveLength(2)
  })
})

describe('combineExports', () => {
  it('returns one export per path with the names merged, deduplicated and sorted', () => {
    const pet = createExport({ names: [{ name: 'Pet' }], path: './models' })
    const order = createExport({ names: [{ name: 'Order' }], path: './models' })
    const result = combineExports([pet, pet, order])

    expect(result).toMatchObject([{ kind: 'Export', names: [{ name: 'Order' }, { name: 'Pet' }], path: './models' }])
  })

  it('keeps type-only and value exports from the same path separate', () => {
    const value = createExport({ names: [{ name: 'petSchema', space: 'value' }], path: './Pet' })
    const typeOnly = createExport({ names: [{ name: 'Pet', space: 'type' }], path: './Pet' })
    const result = combineExports([value, typeOnly])

    expect(result).toHaveLength(2)
  })

  it('returns wildcard exports before named ones, type-only first, then sorted by path', () => {
    const named = createExport({ names: [{ name: 'Pet' }], path: './Pet' })
    const c = createExport({ names: [{ name: '*' }], path: './c' })
    const a = createExport({ names: [{ name: '*' }], path: './a' })
    const typeOnly = createExport({ names: [{ name: '*', space: 'type' }], path: './b' })
    const result = combineExports([named, c, a, typeOnly])

    expect(result.map((e) => e.path)).toStrictEqual(['./b', './a', './c', './Pet'])
  })

  it('deduplicates namespace alias exports', () => {
    const exp = createExport({ names: [{ name: '*', alias: 'utils' }], path: './utils' })
    const result = combineExports([exp, exp])

    expect(result).toHaveLength(1)
  })

  it('drops empty-array named exports', () => {
    const exp = createExport({ names: [], path: './empty' })
    const result = combineExports([exp])

    expect(result).toHaveLength(0)
  })
})

describe('combineImports', () => {
  it('keeps a default import when its local name appears in the source', () => {
    const imp = createImport({ names: [{ name: 'default', alias: 'z' }], path: 'zod' })

    expect(combineImports([imp], [], 'const schema = z.string()')).toMatchObject([{ names: imp.names, path: imp.path }])
  })

  it.each([
    { label: 'only inside a longer identifier', source: 'export type Used = PetStatus' },
    { label: 'next to a non-ASCII identifier character', source: 'const éPet = 1' },
  ])('drops an import whose name occurs $label', ({ source }) => {
    const imp = createImport({ names: [{ name: 'Pet' }], path: './Pet' })

    expect(combineImports([imp], [], source)).toStrictEqual([])
  })

  it('retains imports that are re-exported even when the source does not use them', () => {
    const imp = createImport({ names: [{ name: 'Pet' }], path: './Pet' })
    const exp = createExport({ names: [{ name: 'Pet' }], path: './Pet' })

    expect(combineImports([imp], [exp], 'const x = 1')).toHaveLength(1)
  })

  it('drops a type import of a name the same path already imports as a value', () => {
    const asType = createImport({ names: [{ name: 'PetStatus', space: 'type' }], path: './models' })
    const asValue = createImport({
      names: [
        { name: 'PetStatus', space: 'value' },
        { name: 'Pet', space: 'type' },
      ],
      path: './models',
    })

    expect(combineImports([asType, asValue], [], 'PetStatus Pet').map((imp) => imp.names)).toStrictEqual([
      [{ name: 'Pet', space: 'type' }],
      [{ name: 'PetStatus', space: 'value' }],
    ])
  })

  it('keeps every import when there is no source to check against', () => {
    expect(combineImports([createImport({ names: [{ name: 'unused' }], path: 'lodash' })], [], '')).toHaveLength(1)
  })

  it('returns one import per path with the names merged, deduplicated and sorted', () => {
    const pet = createImport({ names: [{ name: 'Pet' }], path: './models' })
    const order = createImport({ names: [{ name: 'Order' }], path: './models' })
    const aliased = createImport({ names: [{ name: 'fakerDE', alias: 'faker' }], path: '@faker-js/faker' })
    const result = combineImports([pet, pet, order, aliased, aliased], [], 'Pet Order faker')

    expect(result).toMatchObject([
      { kind: 'Import', names: [{ name: 'Order' }, { name: 'Pet' }], path: './models' },
      { kind: 'Import', names: [{ name: 'fakerDE', alias: 'faker' }], path: '@faker-js/faker' },
    ])
  })

  it('sorts the same paths by each importing file, not by the first one seen', () => {
    const helper = '/project/src/hooks/helper.ts'
    const pet = '/project/src/types/Pet.ts'
    const sortFrom = (root: string) =>
      combineImports(
        [createImport({ names: [{ name: 'helper' }], path: helper, root }), createImport({ names: [{ name: 'Pet' }], path: pet, root })],
        [],
        'helper Pet',
      ).map((i) => i.path)

    expect(sortFrom('/project/src/hooks/usePet.ts')).toStrictEqual([pet, helper])
    expect(sortFrom('/project/src/types/Order.ts')).toStrictEqual([helper, pet])
  })

  it('skips an import when path equals root', () => {
    const imp = createImport({ names: [{ name: 'self' }], path: 'src/pet.ts', root: 'src/pet.ts' })
    const result = combineImports([imp], [], 'self')

    expect(result).toHaveLength(0)
  })

  it('keeps a default import when a named import from the same path is used', () => {
    const client = createImport({ names: [{ name: 'default', alias: 'client' }], path: '@kubb/plugin-axios/clients/axios' })
    const types = createImport({ names: [{ name: 'Client', space: 'type' }], path: '@kubb/plugin-axios/clients/axios' })
    // The merged grouped source omits the function body, so `client` is absent, but `Client` is referenced.
    const result = combineImports([client, types], [], 'type Options = Client')

    expect(result).toMatchObject([{ names: [{ name: 'default', alias: 'client' }] }, { names: [{ name: 'Client', space: 'type' }] }])
  })

  it('still drops a default import when no named import from the same path is used', () => {
    const client = createImport({ names: [{ name: 'default', alias: 'client' }], path: '@kubb/plugin-axios/clients/axios' })
    const types = createImport({ names: [{ name: 'Client', space: 'type' }], path: '@kubb/plugin-axios/clients/axios' })
    const result = combineImports([client, types], [], 'const x = 1')

    expect(result).toHaveLength(0)
  })

  // Over 128 imports, so these run the identifier index rather than a scan per name. Names are
  // zero-padded so no name is a substring of another, which substring matching would keep.
  const indexedImports = () =>
    Array.from({ length: 200 }, (_, index) => {
      const name = `Model${String(index).padStart(3, '0')}`
      return createImport({ names: [{ name }], path: `./${name}.ts` })
    })

  it('drops an indexed name that only occurs inside a longer identifier, like an unindexed one', () => {
    const result = combineImports(indexedImports(), [], 'export type Used = Model000Extended | éModel001 | Model002é | 𐐀Model003 | Model004𐐀 | Array<Model005>')

    expect(result.map((node) => node.path)).toStrictEqual(['./Model005.ts'])
  })
})
