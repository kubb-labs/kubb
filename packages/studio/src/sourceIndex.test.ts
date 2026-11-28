import { ast } from '@kubb/ast'
import type { Adapter } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { buildSourceIndex, createSourceIndexCollector } from './sourceIndex.ts'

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

const petText = ['/** Generated */', '', '/**', ' * type Pet in a comment', ' */', 'export type Pet = { id: number }'].join('\n')

function collect() {
  const collector = createSourceIndexCollector()
  collector.onFileProcessed({
    file: createFile({
      baseName: 'Pet.ts',
      path: 'src/gen/Pet.ts',
      sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
      imports: [],
      exports: [],
    }),
    source: petText,
  })
  // A file without pointers, such as a barrel, is not indexed.
  collector.onFileProcessed({
    file: createFile({
      baseName: 'index.ts',
      path: 'src/gen/index.ts',
      sources: [createSource({ nodes: [createText('')] })],
      imports: [],
      exports: [],
    }),
    source: "export * from './Pet'",
  })
  return collector
}

describe('buildSourceIndex', () => {
  it('links each declaration to its file and line, and each schema to the operations that use it', () => {
    const index = buildSourceIndex({ files: collect().files, input, positions: true })

    expect(index.entries).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', kind: 'schema', path: 'src/gen/Pet.ts', line: 6, column: 13 }])
    expect(index.operations).toEqual([
      { pointer: '#/paths/~1pet~1{petId}/get', operationId: 'getPetById', method: 'GET', path: '/pet/{petId}' },
      { pointer: '#/paths/~1user~1logout/get', operationId: 'logout', method: 'GET', path: '/user/logout' },
    ])
    // `Tag` is used through `Pet`.
    expect(index.usedBy).toEqual({
      '#/components/schemas/Pet': ['#/paths/~1pet~1{petId}/get'],
      '#/components/schemas/Tag': ['#/paths/~1pet~1{petId}/get'],
    })
  })

  it('places each pointer in the spec with the adapter', () => {
    const source = ['components:', '  schemas:', '    Pet:', '      type: object'].join('\n')
    const adapter = {
      locate: (text: string, location: { pointer: string }) => {
        if (location.pointer !== '#/components/schemas/Pet') return undefined
        const start = text.indexOf('Pet:')
        return { start, end: start + 3 }
      },
    } as unknown as Adapter

    const index = buildSourceIndex({ files: collect().files, input, positions: true, spec: { adapter, source, path: 'petStore.yaml' } })

    expect(index.spec).toEqual({ path: 'petStore.yaml', positions: { '#/components/schemas/Pet': { line: 3, column: 5 } } })
  })

  it('has no spec positions when the adapter cannot place pointers', () => {
    const index = buildSourceIndex({ files: collect().files, input, positions: true, spec: { adapter: undefined, source: '', path: 'petStore.yaml' } })

    expect(index.spec).toBeUndefined()
  })

  it('counts positions in the written text when the printed text starts with whitespace', () => {
    const collector = createSourceIndexCollector()
    const source = '\n\nexport type Pet = number'
    collector.onFileProcessed({
      file: createFile({
        baseName: 'Pet.ts',
        path: 'src/gen/Pet.ts',
        sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
        imports: [],
        exports: [],
      }),
      source,
    })

    const [entry] = buildSourceIndex({ files: collector.files, input, positions: true }).entries

    // The storage writes `export type Pet = number`, so `Pet` is on line 1.
    expect(entry).toMatchObject({ line: 1, column: 13 })
  })

  it('keeps an entry without a position when the file is not TypeScript', () => {
    const collector = createSourceIndexCollector()
    collector.onFileProcessed({
      file: createFile({
        baseName: 'pet.json',
        path: 'src/gen/pet.json',
        sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
        imports: [],
        exports: [],
      }),
      source: '{ "Pet": {} }',
    })

    const [entry] = buildSourceIndex({ files: collector.files, input, positions: true }).entries

    expect(entry).toEqual({ name: 'Pet', pointer: '#/components/schemas/Pet', kind: 'schema', path: 'src/gen/pet.json' })
  })

  it('leaves out positions when the written files were rewritten after printing', () => {
    const index = buildSourceIndex({ files: collect().files, input, positions: false })

    expect(index.entries).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', kind: 'schema', path: 'src/gen/Pet.ts' }])
  })
})
