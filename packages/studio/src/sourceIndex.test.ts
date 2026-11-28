import { ast } from '@kubb/ast'
import type { Adapter } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { buildSourceIndex, candidatePointers, createSourceIndexCollector } from './sourceIndex.ts'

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
      path: '/project/src/gen/Pet.ts',
      sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
      imports: [],
      exports: [],
    }),
    source: petText,
    spans: [{ start: 18, end: petText.length, name: petText.indexOf('Pet =') }],
  })
  // A file without pointers, such as a barrel, is not indexed.
  collector.onFileProcessed({
    file: createFile({
      baseName: 'index.ts',
      path: '/project/src/gen/index.ts',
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
    const index = buildSourceIndex({ root: '/project', files: collect().files, input, positions: true })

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

    const index = buildSourceIndex({ root: '/project', files: collect().files, input, positions: true, spec: { adapter, source, path: 'petStore.yaml' } })

    expect(index.spec).toEqual({ path: 'petStore.yaml', positions: { '#/components/schemas/Pet': { line: 3, column: 5 } } })
  })

  it('has no spec positions when the adapter cannot place pointers', () => {
    const index = buildSourceIndex({ root: '/project', files: collect().files, input, positions: true, spec: { adapter: undefined, source: '' } })

    expect(index.spec).toBeUndefined()
  })

  it('counts positions in the written text when the printed text starts with whitespace', () => {
    const collector = createSourceIndexCollector()
    const source = '\n\nexport type Pet = number'
    collector.onFileProcessed({
      file: createFile({
        baseName: 'Pet.ts',
        path: '/project/src/gen/Pet.ts',
        sources: [{ ...createSource({ name: 'Pet', nodes: [createText('')] }), pointer: '#/components/schemas/Pet' }],
        imports: [],
        exports: [],
      }),
      source,
      spans: [{ start: 2, end: source.length, name: source.indexOf('Pet') }],
    })

    const [entry] = buildSourceIndex({ root: '/project', files: collector.files, input, positions: true }).entries

    // The storage writes `export type Pet = number`, so `Pet` is on line 1.
    expect(entry).toMatchObject({ line: 1, column: 13 })
  })

  it('leaves out positions when the written files were rewritten after printing', () => {
    const index = buildSourceIndex({ root: '/project', files: collect().files, input, positions: false })

    expect(index.entries).toEqual([{ name: 'Pet', pointer: '#/components/schemas/Pet', kind: 'schema', path: 'src/gen/Pet.ts' }])
  })
})

describe('candidatePointers', () => {
  it('tries the pointer, then without the allOf an adapter added, then each parent key', () => {
    expect(candidatePointers('#/components/schemas/Pet/allOf/1/properties/status')).toEqual([
      '#/components/schemas/Pet/allOf/1/properties/status',
      '#/components/schemas/Pet/properties/status',
      '#/components/schemas/Pet/properties',
      '#/components/schemas/Pet',
    ])
    expect(candidatePointers('#/paths/~1pet/post')).toEqual(['#/paths/~1pet/post'])
  })
})
