import { ast, type FileNode } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { createDefinitions } from './definitions.ts'
import { rewriteFile } from './fileRewriter.ts'

const { createConst, createFile, createImport, createSource, createText, createType } = ast.factory

const modelFile = createFile({
  baseName: 'models.ts',
  path: '/gen/models.ts',
  inline: true,
  imports: [createImport({ name: ['z'], path: 'zod' })],
  sources: [
    createSource({ name: 'Pet', isTypeOnly: true, nodes: [createType({ name: 'Pet', export: true, nodes: [createText('{ id: number }')] })] }),
    createSource({ name: 'petSchema', nodes: [createConst({ name: 'petSchema', export: true, nodes: [createText('z.object({ id: z.number() })')] })] }),
    createSource({ name: 'loop', nodes: [createConst({ name: 'loop', export: true, nodes: [createText('[loop]')] })] }),
  ],
})

function clientFile(code: string, names: Array<string>): FileNode {
  return createFile({
    baseName: 'client.ts',
    path: '/gen/client.ts',
    imports: [createImport({ name: names, path: '/gen/models.ts', root: '/gen/client.ts' })],
    sources: [createSource({ name: 'client', nodes: [createText(code)] })],
  })
}

function rewrite(file: FileNode) {
  const definitions = createDefinitions({ virtual: new Map([[modelFile.path, modelFile]]), lang: 'ts' })
  return rewriteFile({ file, definitions })
}

function texts(file: FileNode): Array<string> {
  return file.sources.flatMap((source) => source.nodes ?? []).map((node) => ast.node.getText([node]))
}

describe('rewriteFile', () => {
  it('writes a type used once in place and drops the import of the virtual file', () => {
    const { file, problems } = rewrite(clientFile('export function client(pet: Pet) {}', ['Pet']))

    expect(problems).toStrictEqual([])
    expect(texts(file)).toStrictEqual(['export function client(pet: ({ id: number })) {}'])
    expect(file.imports).toStrictEqual([])
  })

  it('declares a type used twice once, as a local type', () => {
    const { file } = rewrite(clientFile('export function client(a: Pet, b: Pet) {}', ['Pet']))

    expect(file.sources[0]?.nodes).toMatchObject([{ kind: 'Type', name: 'Pet' }])
    expect(texts(file).at(-1)).toBe('export function client(a: Pet, b: Pet) {}')
  })

  it('declares a value as a local constant and carries the import its body uses', () => {
    const { file } = rewrite(clientFile('export const client = petSchema.parse', ['petSchema']))

    expect(file.sources[0]?.nodes).toMatchObject([{ kind: 'Const', name: 'petSchema' }])
    expect(file.imports).toMatchObject([{ path: 'zod' }])
  })

  it('aliases a carried import whose name the file already binds', () => {
    const base = clientFile('export const client = petSchema', ['petSchema'])
    const file = createFile({ ...base, sources: [createSource({ name: 'z', nodes: [createText('const z = 1')] }), ...base.sources] })

    const { file: rewritten } = rewrite(file)

    expect(rewritten.imports).toMatchObject([{ path: 'zod', names: [{ name: 'z', alias: 'z2' }] }])
  })

  it('reports a value defined in terms of itself at the file that defines it, and keeps the name', () => {
    const { file, problems } = rewrite(clientFile('export const client = loop', ['loop']))

    expect(problems).toStrictEqual([{ path: '/gen/models.ts', message: '"loop" from "/gen/models.ts" is defined in terms of itself.' }])
    expect(texts(file).at(-1)).toBe('export const client = loop')
  })
})
