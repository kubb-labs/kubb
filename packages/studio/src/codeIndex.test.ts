import { ast } from '@kubb/ast'
import type { Adapter, KubbBuildStartContext, Parser } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { buildCodeIndex, createCodeIndexCollector } from './codeIndex.ts'

const { createContent, createFile, createInput, createOperation, createResponse, createSchema, createSource, createText } = ast.factory

const input = createInput({
  schemas: [
    { ...createSchema({ type: 'object', name: 'Tag' }), pointer: '#/components/schemas/Tag' },
    {
      ...createSchema({
        type: 'object',
        name: 'Pet',
        properties: [ast.factory.createProperty({ name: 'tag', schema: createSchema({ type: 'ref', name: 'Tag' }), required: false })],
      }),
      pointer: '#/components/schemas/Pet',
    },
  ],
  operations: [
    {
      ...createOperation({
        operationId: 'getPetById',
        method: 'GET',
        path: '/pet/{petId}',
        responses: [
          createResponse({
            statusCode: '200',
            content: [createContent({ contentType: 'application/json', schema: createSchema({ type: 'ref', name: 'Pet' }) })],
          }),
        ],
      }),
      pointer: '#/paths/~1pet~1{petId}/get',
    },
    { ...createOperation({ operationId: 'logout', method: 'GET', path: '/user/logout' }), pointer: '#/paths/~1user~1logout/get' },
  ],
  meta: { title: 'Pets' },
})

// A stand-in for a parser's `find`: it finds `<name> =` after `type`, so any parser shape works here.
const parsers = [
  {
    extNames: ['.ts'],
    find: (text: string) => [...text.matchAll(/^export type (\w+) =/gm)].map((match) => ({ name: match[1]!, offset: match.index + 'export type '.length })),
  } as unknown as Parser,
]

const petText = ['/** Generated */', '', '/**', ' * type Pet in a comment', ' */', 'export type Pet = { id: number }'].join('\n')

const petFile = (path = 'src/gen/Pet.ts') =>
  createFile({
    baseName: 'Pet.ts',
    path,
    sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
    imports: [],
    exports: [],
  })

/** Runs a collector the way a build does: the build starts, then Kubb writes each file. */
function collect(files: Array<{ file: ReturnType<typeof createFile>; source: string }>, { placeDeclarations = true, withParsers = parsers } = {}) {
  const collector = createCodeIndexCollector({ placeDeclarations, relativePath: (root, filePath) => filePath.replace(`${root}/`, '') })
  collector.onBuildStart({ config: { root: '/project', parsers: withParsers } } as unknown as KubbBuildStartContext)
  for (const { file, source } of files) collector.onFileProcessed({ file, source })
  return collector.declarations
}

const petFiles = () => [
  { file: petFile('/project/src/gen/Pet.ts'), source: petText },
  // A file without pointers, such as a barrel, is not indexed.
  {
    file: createFile({
      baseName: 'index.ts',
      path: '/project/src/gen/index.ts',
      sources: [createSource({ nodes: [createText('')] })],
      imports: [],
      exports: [],
    }),
    source: "export * from './Pet'",
  },
]

describe('buildCodeIndex', () => {
  it('links each declaration to its file and line, and each schema to the operations that use it', () => {
    const index = buildCodeIndex({ declarations: collect(petFiles()), input })

    expect(index.declarations).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', kind: 'schema', path: 'src/gen/Pet.ts', line: 6, column: 13 }])
    expect(index.operations).toEqual([
      { pointer: '#/paths/~1pet~1{petId}/get', operationId: 'getPetById', method: 'GET', path: '/pet/{petId}' },
      { pointer: '#/paths/~1user~1logout/get', operationId: 'logout', method: 'GET', path: '/user/logout' },
    ])
    // Every schema is listed, and `Tag` is used through `Pet`.
    expect(index.usedBy).toEqual({
      '#/components/schemas/Pet': ['#/paths/~1pet~1{petId}/get'],
      '#/components/schemas/Tag': ['#/paths/~1pet~1{petId}/get'],
    })
  })

  it('places each pointer in the input with the adapter', () => {
    const text = ['components:', '  schemas:', '    Pet:', '      type: object'].join('\n')
    const adapter = {
      locate: (source: string, location: { pointer: string }) => {
        if (location.pointer !== '#/components/schemas/Pet') return undefined
        const start = source.indexOf('Pet:')
        return { start, end: start + 3 }
      },
    } as unknown as Adapter

    const index = buildCodeIndex({ declarations: collect(petFiles()), input, inputFile: { adapter, text, path: 'petStore.yaml' } })

    expect(index.inputPositions).toEqual({ path: 'petStore.yaml', positions: { '#/components/schemas/Pet': { line: 3, column: 5 } } })
  })

  it('has no input positions when the adapter cannot place pointers', () => {
    const index = buildCodeIndex({ declarations: collect(petFiles()), input, inputFile: { adapter: undefined, text: '', path: 'petStore.yaml' } })

    expect(index.inputPositions).toBeUndefined()
  })

  it('counts positions in the written text when the printed text starts with whitespace', () => {
    const [declaration] = collect([{ file: petFile(), source: '\n\nexport type Pet = number' }])

    // The storage writes `export type Pet = number`, so `Pet` is on line 1.
    expect(declaration).toMatchObject({ line: 1, column: 13 })
  })

  it('keeps a declaration without a position when no parser claims the file', () => {
    const json = createFile({
      baseName: 'pet.json',
      path: 'src/gen/pet.json',
      sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
      imports: [],
      exports: [],
    })

    expect(collect([{ file: json, source: '{ "Pet": {} }' }])).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', path: 'src/gen/pet.json' }])
  })

  it('places no declaration when the parser of the file has no find', () => {
    const declarations = collect(petFiles(), { withParsers: [{ extNames: ['.ts'] } as unknown as Parser] })

    expect(declarations).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', path: 'src/gen/Pet.ts' }])
  })

  it('leaves out positions when the written files were rewritten after printing', () => {
    expect(collect(petFiles(), { placeDeclarations: false })).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', path: 'src/gen/Pet.ts' }])
  })

  it('tells operations from schemas by the input AST, whatever the pointers look like', () => {
    const file = createFile({
      baseName: 'Pet.ts',
      path: 'src/gen/Pet.ts',
      sources: [
        { ...createSource({ name: 'GetPetByIdPathParams', nodes: [createText('')] }), pointer: '#/paths/~1pet~1{petId}/get/parameters/0' },
        { ...createSource({ name: 'Legacy', nodes: [createText('')] }), pointer: '#/definitions/Legacy' },
      ],
      imports: [],
      exports: [],
    })

    const kinds = buildCodeIndex({ declarations: collect([{ file, source: '' }]), input }).declarations.map((item) => [item.name, item.kind])

    expect(kinds).toEqual([
      ['GetPetByIdPathParams', 'operation'],
      ['Legacy', 'schema'],
    ])
  })
})
