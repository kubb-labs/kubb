import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { replaceIdentifiers } from './identifiers.ts'
import { createFileInliner } from './file-inliner.ts'
import type { InlineTextKind } from './rewrite-nodes.ts'

describe('replaceIdentifiers', () => {
  const swap = (text: string, kind?: InlineTextKind) => replaceIdentifiers(text, (name) => (name === 'Name' ? 'Pet' : undefined), { lang: 'ts', kind })

  it('replaces references', () => {
    expect(swap('Array<Name> | Name[]')).toBe('Array<Pet> | Pet[]')
    expect(swap('T extends string ? Name : never')).toBe('T extends string ? Pet : never')
    expect(swap('{ body: Name; tags?: [...Name] }')).toBe('{ body: Pet; tags?: [...Pet] }')
    expect(swap('`${Name}`')).toBe('`${Pet}`')
  })

  it('leaves strings, comments, member access, keys and longer names alone', () => {
    expect(swap(`'Name' "Name" \`Name\``)).toBe(`'Name' "Name" \`Name\``)
    expect(swap('// Name\n/* Name */')).toBe('// Name\n/* Name */')
    expect(swap('x.Name x?.Name')).toBe('x.Name x?.Name')
    expect(swap('{ Name: 1, Name?: 2 }\n(Name: string) => void')).toBe('{ Name: 1, Name?: 2 }\n(Name: string) => void')
    expect(swap('NameKey PetName 0xName')).toBe('NameKey PetName 0xName')
  })

  it('leaves bound names, method names and enum members alone', () => {
    expect(swap('function f<Name>(x: Name): Name {}', 'code')).toBe('function f<Name>(x: Name): Name {}')
    expect(swap('{ Name(): void; other: Name }', 'type')).toBe('{ Name(): void; other: Pet }')
    expect(swap('{ Name() { return Name } }', 'value')).toBe('{ Name() { return Pet } }')
    expect(swap('enum E { Name }', 'code')).toBe('enum E { Name }')
  })

  it('reads a function body, where `return` is allowed, as `body`', () => {
    expect(swap('const pet: Name = load()\nreturn { pet, other: Name }', 'body')).toBe('const pet: Pet = load()\nreturn { pet, other: Pet }')
    expect(swap('return withUnwrap<Name>(client<Name>({ ...config }))', 'body')).toBe('return withUnwrap<Pet>(client<Pet>({ ...config }))')
  })

  it('keeps a shorthand key when the value ends in a line comment', () => {
    expect(swap('{ Name } // note', 'value')).toBe('{ Name: Pet } // note')
  })

  it('keeps the export name of an exported reference', () => {
    expect(swap('export { Name }', 'code')).toBe('export { Pet as Name }')
    expect(swap('export { Name as Other }', 'code')).toBe('export { Pet as Other }')
  })

  it('reads a fragment as the kind it is given', () => {
    expect(swap('options: Name, x = Name', 'parameters')).toBe('options: Pet, x = Pet')
    expect(swap('TData = Name', 'typeParameters')).toBe('TData = Pet')
  })

  it('reads past a quote inside a regex literal', () => {
    expect(swap("const r = /'/; let p: Name")).toBe("const r = /'/; let p: Pet")
  })

  it('leaves JSX text and attribute names alone in tsx', () => {
    const text = '<Name Name="x">Name {Name}</Name>'
    expect(replaceIdentifiers(text, (name) => (name === 'Name' ? 'Pet' : undefined), { lang: 'tsx' })).toBe('<Name Name="x">Name {Pet}</Name>')
  })
})

describe('inline', () => {
  const { createFile, createImport, createSource, createText, createType } = ast.factory
  const models = createFile({
    baseName: 'pet.ts',
    path: '/gen/models/pet.ts',
    inline: true,
    sources: [createSource({ name: 'Pet', nodes: [createType({ name: 'Pet', nodes: [createText('{ id: number }')] })], space: 'type' })],
  })
  const client = createFile({
    baseName: 'pet.ts',
    path: '/gen/clients/pet.ts',
    imports: [createImport({ names: [{ name: 'Pet', space: 'type' }], path: '/gen/models/pet.ts', root: '/gen/clients/pet.ts' })],
    sources: [createSource({ nodes: [createText('let pet: Pet')] })],
  })

  it('reports a file it cannot inline into, such as a .vue file', () => {
    const component = createFile({ ...client, baseName: 'Pet.vue', path: '/gen/components/Pet.vue' })
    const { files, problems } = createFileInliner().inline([models, component])

    expect(files).toEqual([])
    expect(problems).toEqual([
      { path: '/gen/components/Pet.vue', message: '".vue" files cannot hold inline sources. Kubb inlines .ts, .js, .tsx and .jsx files.' },
    ])
  })
})
