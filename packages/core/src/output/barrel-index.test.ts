import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Diagnostic } from '../diagnostics/diagnostics.ts'
import type { BarrelType } from '../extension/plugin-output.ts'
import { buildBarrelIndex, getBarrelFiles } from './barrel.ts'

function makeFile(filePath: string, names: Array<string> = [], isTypeOnly = false) {
  return ast.factory.createFile({
    path: filePath,
    baseName: filePath.split('/').pop() as `${string}.${string}`,
    sources: names.map((name) =>
      ast.factory.createSource({ name, export: true, nodes: [ast.factory.createText(`export const ${name} = null`)], space: isTypeOnly ? 'type' : 'value' }),
    ),
    imports: [],
    exports: [],
  })
}

const ROOT = '/workspace/src/gen/types'

type CollisionRow = { scenario: string; barrelType: BarrelType; files: Array<ast.FileNode>; exportCount: number }

// The names a barrel exports with `export * as Name`.
function namespacesOf(file: ast.FileNode | undefined): Array<string> {
  return (file?.exports ?? []).flatMap((item) => item.names.flatMap(({ name, alias }) => (name === '*' && alias ? [alias] : [])))
}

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

    expect(barrels[0]!.exports[0]?.names).toMatchObject([{ name: 'Pet' }])
  })

  const collisions: Array<CollisionRow> = [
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

  it.each([
    { barrelType: 'named', nested: false, exports: [[{ name: 'Pet', space: 'value' }]] },
    { barrelType: 'all', nested: false, exports: [[{ name: '*', space: 'value' }]] },
    { barrelType: 'named', nested: true, exports: [[{ name: '*', space: 'value' }]] },
  ] as const)('exports a type and a value with one name in one file once (type $barrelType, nested $nested)', ({ barrelType, nested, exports }) => {
    const diagnostics: Array<Diagnostic> = []
    const source = (code: string, space: ast.Space) => ast.factory.createSource({ name: 'Pet', export: true, space, nodes: [ast.factory.createText(code)] })
    const file = {
      ...makeFile(`${ROOT}/pets/pet.ts`),
      sources: [source('export const Pet = 1', 'value'), source('export type Pet = typeof Pet', 'type')],
    }

    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files: [file] }), barrelType, nested }),
    )

    expect(diagnostics).toStrictEqual([])
    expect(barrels.at(-1)?.exports.map(({ names }) => names)).toStrictEqual(exports)
  })

  it('accepts a private declaration with one name in two files for type all', () => {
    const diagnostics: Array<Diagnostic> = []
    const withHelper = (path: string, name: string) => ({
      ...makeFile(path),
      sources: [
        ast.factory.createSource({ name: 'helper', nodes: [ast.factory.createText('const helper = 1')] }),
        ast.factory.createSource({ name, export: true, nodes: [ast.factory.createText(`export const ${name} = helper`)] }),
      ],
    })
    const files = [withHelper(`${ROOT}/pets/cat.ts`, 'cat'), withHelper(`${ROOT}/pets/dog.ts`, 'dog')]

    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all' }),
    )

    expect(diagnostics).toStrictEqual([])
    expect(barrels.at(-1)?.exports.map(({ path }) => path)).toStrictEqual(['./pets/cat.ts', './pets/dog.ts'])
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

  it('returns a barrel per subdirectory grouping its files when recursive is true', () => {
    const files = [makeFile(`${ROOT}/pets/listPets.ts`), makeFile(`${ROOT}/pets/createPet.ts`), makeFile(`${ROOT}/users/getUser.ts`)]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'all', recursive: true })]

    expect(barrels.map((b) => b.path).toSorted()).toStrictEqual([`${ROOT}/index.ts`, `${ROOT}/pets/index.ts`, `${ROOT}/users/index.ts`])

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

    expect(barrels.map((b) => b.path).toSorted()).toStrictEqual([`${ROOT}/index.ts`, `${ROOT}/pets/index.ts`, `${ROOT}/pets/tags/index.ts`])

    const rootBarrel = barrels.find((b) => b.path === `${ROOT}/index.ts`)!
    expect(rootBarrel.exports.map((e) => e.path)).toStrictEqual(['./pet.ts', './pets/index.ts'])

    const petsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/index.ts`)!
    expect(petsBarrel.exports.map((e) => e.path)).toStrictEqual(['./listPets.ts', './tags/index.ts'])

    const tagsBarrel = barrels.find((b) => b.path === `${ROOT}/pets/tags/index.ts`)!
    expect(tagsBarrel.exports.map((e) => e.path)).toStrictEqual(['./getTag.ts'])
  })

  it.each([
    ['pet-service', 'PetService'],
    ['123-pets', '_123Pets'],
  ])('creates the valid namespace %s as %s', (directory, name) => {
    const files = [makeFile(`${ROOT}/${directory}/getPet.ts`, ['getPet'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })]

    expect(namespacesOf(barrels.at(-1))).toStrictEqual([name])
  })

  it('reports namespaces whose normalized directory names collide', () => {
    const diagnostics: Array<Diagnostic> = []
    const files = [makeFile(`${ROOT}/pet-service/getPet.ts`, ['getPet']), makeFile(`${ROOT}/pet_service/addPet.ts`, ['addPet'])]
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })],
    )

    expect(namespacesOf(barrels.at(-1))).toStrictEqual(['PetService'])
    expect(diagnostics).toMatchObject([{ code: Diagnostics.code.barrelDuplicateExport, severity: 'error' }])
  })

  it('reports a namespace that collides with a standalone export in a child barrel', () => {
    const diagnostics: Array<Diagnostic> = []
    const files = [makeFile(`${ROOT}/PetService/getPet.ts`, ['PetService'])]
    const barrels = Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })],
    )

    expect(namespacesOf(barrels.at(-1))).toStrictEqual([])
    expect(diagnostics).toMatchObject([{ code: Diagnostics.code.barrelDuplicateExport, severity: 'error' }])
  })

  it('namespaces only immediate groups and skips directories with no indexable exports', () => {
    const hidden = makeFile(`${ROOT}/hidden/internal.ts`, ['internal'])
    hidden.sources[0]!.export = false
    const files = [hidden, makeFile(`${ROOT}/PetService/admin/getPet.ts`, ['getPet'])]
    const barrels = [...getBarrelFiles({ index: buildBarrelIndex({ outputPath: ROOT, files }), barrelType: 'named', namespace: true })]

    expect(barrels.map((file) => file.path)).not.toContain(`${ROOT}/hidden/index.ts`)
    expect(barrels.find((file) => file.path === `${ROOT}/PetService/index.ts`)?.exports).toMatchObject([{ path: './admin/index.ts' }])
    expect(namespacesOf(barrels.find((file) => file.path === `${ROOT}/PetService/index.ts`))).toStrictEqual([])
    expect(namespacesOf(barrels.at(-1))).toStrictEqual(['PetService'])
  })
})
