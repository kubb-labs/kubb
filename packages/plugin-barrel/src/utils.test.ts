import { ast } from '@kubb/kit'
import { Diagnostics } from '@kubb/core'
import type { Diagnostic } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { buildBarrelIndex, getBarrelFiles } from './utils.ts'
import type { BarrelType } from './types.ts'

function makeFile(filePath: string, names: Array<string> = [], isTypeOnly = false) {
  return ast.factory.createFile({
    path: filePath,
    baseName: filePath.split('/').pop() as `${string}.${string}`,
    sources: names.map((name) => ast.factory.createSource({ name, export: true, isTypeOnly, nodes: [ast.factory.createText(`export const ${name} = null`)] })),
    imports: [],
    exports: [],
  })
}

const ROOT = '/workspace/src/gen/types'

type CollisionRow = { scenario: string; barrelType: BarrelType; files: Array<ast.FileNode>; exportCount: number }

describe('getBarrelFiles', () => {
  it('returns one wildcard barrel for flat files and skips files outside the root', () => {
    const files = [makeFile(`${ROOT}/user.ts`), makeFile(`${ROOT}/pet.ts`), makeFile('/workspace/src/gen/other/pet.ts')]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all' })]

    expect(barrels).toHaveLength(1)
    expect(barrels[0]!.path).toBe(`${ROOT}/index.ts`)
    expect(barrels[0]!.exports.map((e) => e.path)).toStrictEqual(['./pet.ts', './user.ts'])
  })

  it('leaves a default export out of a named barrel', () => {
    const file = makeFile(`${ROOT}/pet.ts`, ['Pet', 'getPet'])
    file.sources[1] = { ...file.sources[1]!, default: true }
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files: [file] }), barrelType: 'named' })]

    expect(barrels[0]!.exports[0]?.name).toStrictEqual(['Pet'])
  })

  it.each(['isIndexable', 'isExportable'] as const)('still lists a source marked with the deprecated %s', (flag) => {
    const file = makeFile(`${ROOT}/pet.ts`, ['Pet'])
    file.sources[0] = { ...file.sources[0]!, export: undefined, [flag]: true }
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files: [file] }), barrelType: 'named' })]

    expect(barrels[0]!.exports[0]?.name).toStrictEqual(['Pet'])
  })

  const collisions: Array<CollisionRow> = [
    { scenario: 'two named value exports', barrelType: 'named', files: [makeFile(`${ROOT}/a.ts`, ['Pet']), makeFile(`${ROOT}/b.ts`, ['Pet'])], exportCount: 1 },
    {
      scenario: 'a value and a type export',
      barrelType: 'named',
      files: [makeFile(`${ROOT}/value.ts`, ['Pet']), makeFile(`${ROOT}/type.ts`, ['Pet'], true)],
      exportCount: 1,
    },
    { scenario: 'two wildcard exports', barrelType: 'all', files: [makeFile(`${ROOT}/a.ts`, ['Pet']), makeFile(`${ROOT}/b.ts`, ['Pet'])], exportCount: 2 },
  ]

  it.each(collisions)('reports a duplicate export and keeps the first one when $scenario share a name', ({ barrelType, files, exportCount }) => {
    const diagnostics: Array<Diagnostic> = []
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType })],
    )

    expect(barrels[0]?.exports).toHaveLength(exportCount)
    expect(diagnostics).toMatchObject([{ code: Diagnostics.code.barrelDuplicateExport, severity: 'error' }])
  })

  it.each(['named', 'all'] as const)('lists a value and a type of the same name in one file once with type %s', (barrelType) => {
    const diagnostics: Array<Diagnostic> = []
    const file = makeFile(`${ROOT}/pet.ts`, ['petSchema'])
    file.sources.push(...makeFile(`${ROOT}/pet.ts`, ['petSchema'], true).sources)
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files: [file] }), barrelType })],
    )

    expect(barrels[0]?.exports).toHaveLength(1)
    expect(diagnostics).toHaveLength(0)
  })

  it('reports a collision once across related barrels', () => {
    const diagnostics: Array<Diagnostic> = []
    const index = buildBarrelIndex({ outputPath: ROOT, files: [makeFile(`${ROOT}/pets/a.ts`, ['Pet']), makeFile(`${ROOT}/pets/b.ts`, ['Pet'])] })
    const reportedCollisions = new Set<string>()
    Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => {
        const pluginBarrels = [...getBarrelFiles({ index, targetPath: `${ROOT}/pets`, barrelType: 'named', reportedCollisions })]
        const rootBarrels = [...getBarrelFiles({ index, barrelType: 'named', reportedCollisions })]
        expect(pluginBarrels).toHaveLength(1)
        expect(rootBarrels).toHaveLength(1)
      },
    )

    expect(diagnostics).toHaveLength(1)
  })

  it('returns a hierarchical barrel per directory with named leaf exports when nested is true', () => {
    const files = [makeFile(`${ROOT}/pets/listPets.ts`, ['listPets']), makeFile(`${ROOT}/users/getUser.ts`, ['getUser'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', nested: true })]

    expect(barrels.map((b) => b.path).sort()).toStrictEqual([`${ROOT}/index.ts`, `${ROOT}/pets/index.ts`, `${ROOT}/users/index.ts`])

    const petsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/index.ts`)!
    expect(petsBarrel.exports[0]?.name).toStrictEqual(['listPets'])

    const rootBarrel = barrels.find((b) => b.path === `${ROOT}/index.ts`)!
    expect(rootBarrel.exports.map((e) => e.path)).toStrictEqual(['./pets/index.ts', './users/index.ts'])
  })

  it('returns a barrel per subdirectory grouping its files when recursive is true', () => {
    const files = [makeFile(`${ROOT}/pets/listPets.ts`), makeFile(`${ROOT}/pets/createPet.ts`), makeFile(`${ROOT}/users/getUser.ts`)]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all', recursive: true })]

    expect(barrels.map((b) => b.path).sort()).toStrictEqual([`${ROOT}/index.ts`, `${ROOT}/pets/index.ts`, `${ROOT}/users/index.ts`])

    const petsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/index.ts`)!
    expect(petsBarrel.exports.map((e) => e.path)).toStrictEqual(['./createPet.ts', './listPets.ts'])
  })

  it('normalizes a `.` segment in a file path the way posix.relative does', () => {
    const files = [makeFile(`${ROOT}/./pets/listPets.ts`), makeFile(`${ROOT}/users/getUser.ts`)]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all', recursive: true })]

    expect(barrels.find((b) => b.path === `${ROOT}/index.ts`)!.exports.map((e) => e.path)).toStrictEqual(['./pets/listPets.ts', './users/getUser.ts'])
  })

  it('returns a barrel per level linking root files and nested directories when depths are mixed', () => {
    const files = [makeFile(`${ROOT}/pet.ts`), makeFile(`${ROOT}/pets/listPets.ts`), makeFile(`${ROOT}/pets/tags/getTag.ts`)]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all', nested: true })]

    expect(barrels.map((b) => b.path).sort()).toStrictEqual([`${ROOT}/index.ts`, `${ROOT}/pets/index.ts`, `${ROOT}/pets/tags/index.ts`])

    const rootBarrel = barrels.find((b) => b.path === `${ROOT}/index.ts`)!
    expect(rootBarrel.exports.map((e) => e.path)).toStrictEqual(['./pet.ts', './pets/index.ts'])

    const petsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/index.ts`)!
    expect(petsBarrel.exports.map((e) => e.path)).toStrictEqual(['./listPets.ts', './tags/index.ts'])

    const tagsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/tags/index.ts`)!
    expect(tagsBarrel.exports.map((e) => e.path)).toStrictEqual(['./getTag.ts'])
  })

  it('adds service namespaces and retains standalone exports with all barrels', () => {
    const files = [makeFile(`${ROOT}/PetService/getPet.ts`, ['getPet'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all', namespace: true })]

    expect(barrels.map((file) => file.path)).toStrictEqual([`${ROOT}/PetService/index.ts`, `${ROOT}/index.ts`])
    expect(barrels[1]?.exports).toMatchObject([{ path: './PetService/index.ts' }, { path: './PetService/index.ts', name: 'PetService', asAlias: true }])
    expect(barrels[0]?.exports[0]?.path).toBe('./getPet.ts')
  })

  it.each([
    ['pet-service', 'PetService'],
    ['123-pets', '_123Pets'],
    ['default', 'Default'],
    ['---', '_'],
  ])('creates the valid namespace %s as %s', (directory, name) => {
    const files = [makeFile(`${ROOT}/${directory}/getPet.ts`, ['getPet'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })]

    expect(barrels.at(-1)?.exports.find((item) => item.asAlias)?.name).toBe(name)
  })

  it('reports namespaces whose normalized directory names collide', () => {
    const diagnostics: Array<Diagnostic> = []
    const files = [makeFile(`${ROOT}/pet-service/getPet.ts`, ['getPet']), makeFile(`${ROOT}/pet_service/addPet.ts`, ['addPet'])]
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })],
    )

    expect(
      barrels
        .at(-1)
        ?.exports.filter((item) => item.asAlias)
        .map((item) => item.name),
    ).toStrictEqual(['PetService'])
    expect(diagnostics).toMatchObject([{ code: Diagnostics.code.barrelDuplicateExport, severity: 'error' }])
  })

  it('reports a namespace that collides with a standalone export in a child barrel', () => {
    const diagnostics: Array<Diagnostic> = []
    const files = [makeFile(`${ROOT}/PetService/getPet.ts`, ['PetService'])]
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })],
    )

    expect(barrels.at(-1)?.exports.some((item) => item.asAlias)).toBe(false)
    expect(diagnostics).toMatchObject([{ code: Diagnostics.code.barrelDuplicateExport, severity: 'error' }])
  })

  it('namespaces only immediate groups and skips directories with no indexable exports', () => {
    const hidden = makeFile(`${ROOT}/hidden/internal.ts`, ['internal'])
    hidden.sources[0]!.export = false
    const files = [hidden, makeFile(`${ROOT}/PetService/admin/getPet.ts`, ['getPet'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })]

    expect(barrels.map((file) => file.path)).not.toContain(`${ROOT}/hidden/index.ts`)
    expect(barrels.find((file) => file.path === `${ROOT}/PetService/index.ts`)?.exports).toMatchObject([{ path: './admin/index.ts' }])
    expect(barrels.find((file) => file.path === `${ROOT}/PetService/index.ts`)?.exports.some((item) => item.asAlias)).toBe(false)
    expect(barrels.at(-1)?.exports.find((item) => item.asAlias)?.name).toBe('PetService')
  })

  it('derives a subtree barrel from a shared index via targetPath', () => {
    const files = [makeFile(`${ROOT}/pets/listPets.ts`, ['listPets']), makeFile(`${ROOT}/users/getUser.ts`, ['getUser'])]
    const index = buildBarrelIndex({ outputPath: ROOT, files })
    const barrels = [...getBarrelFiles({ index, targetPath: `${ROOT}/pets`, barrelType: 'named' })]

    expect(barrels).toHaveLength(1)
    expect(barrels[0]!.path).toBe(`${ROOT}/pets/index.ts`)
    expect(barrels[0]!.exports[0]?.name).toStrictEqual(['listPets'])
  })
})
