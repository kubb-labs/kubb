import { hash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createText } from './code.ts'
import { createFile, createImport, createSource } from './file.ts'

describe('createFile', () => {
  it('creates a File node with a non-empty id', () => {
    const file = createFile({
      baseName: 'petStore.ts',
      path: 'src/models/petStore.ts',
    })

    expect(file.kind).toBe('File')
    expect(typeof file.id).toBe('string')
    expect(file.id.length).toBeGreaterThan(0)
  })

  it('gives every file of one path the SHA-256 of that path as id', () => {
    const ids = ['src/models/pet.ts', 'src/models/order.ts', 'src/models/pet.ts'].map((path) => createFile({ baseName: 'pet.ts', path }).id)

    expect(ids).toStrictEqual([
      hash('sha256', 'src/models/pet.ts', 'hex'),
      hash('sha256', 'src/models/order.ts', 'hex'),
      hash('sha256', 'src/models/pet.ts', 'hex'),
    ])
  })

  it('throws when baseName has no extension', () => {
    expect(() =>
      createFile({
        baseName: 'petStore' as `.${string}`,
        path: 'src/petStore',
      }),
    ).toThrow(/No extname found/)
  })

  it('drops imports that resolve to the containing file (self-imports)', () => {
    const selfImport = createImport({ names: [{ name: 'Pet' }], path: 'src/pets.ts' })
    const crossFileImport = createImport({ names: [{ name: 'Order' }], path: 'src/orders.ts' })
    const bareImport = createImport({ names: [{ name: 'z' }], path: 'zod' })
    const src = createSource({
      nodes: [createText('const value: Pet & Order = z.parse()')],
    })
    const file = createFile({
      baseName: 'pets.ts',
      path: 'src/pets.ts',
      sources: [src],
      imports: [selfImport, crossFileImport, bareImport],
    })

    const paths = file.imports.map((i) => i.path)
    expect(paths).not.toContain('src/pets.ts')
    expect(paths).toContain('src/orders.ts')
    expect(paths).toContain('zod')
  })

  it('drops imports of locally defined names even when the path differs and keeps the non-local names of a grouped import', () => {
    // When output is consolidated the file can live at one path while the import for `Pet`
    // resolves to the per-schema path, so the strings differ and the path filter cannot match.
    const selfNamedImport = createImport({ names: [{ name: 'Pet' }], path: 'src/models/Pet.ts' })
    const mixedImport = createImport({ names: [{ name: 'Pet' }, { name: 'Order' }], path: 'src/models/Order.ts' })
    const petSource = createSource({ name: 'Pet', nodes: [createText('export type Pet = { order: Order }')], export: true })
    const file = createFile({
      baseName: 'pet.ts',
      path: 'src/models/pet.ts',
      sources: [petSource],
      imports: [selfNamedImport, mixedImport],
    })

    const names = file.imports.flatMap((i) => i.names.map((item) => item.name))
    expect(names).not.toContain('Pet')
    expect(names).toContain('Order')
  })
})
