import { ast } from '@kubb/ast'
import { describe, expect, it, vi } from 'vitest'
import { printExport, printImport, printSource } from './module-declarations.ts'

function print(...nodes: Array<ast.CodeNode>): string {
  return printSource(ast.factory.createSource({ nodes }))
}

describe('ast.file.getRelativePath', () => {
  it('returns a ../ path when the target sits outside the importing file directory', () => {
    expect(ast.file.getRelativePath('/root/src/models/pet.ts', '/root/lib/client.ts')).toBe('../../lib/client.ts')
  })

  it('prefixes a sibling with ./ and keys a relative input on the working directory', () => {
    expect(ast.file.getRelativePath('/root/src/pet.ts', '/root/src/models/tag.ts')).toBe('./models/tag.ts')
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue('/a')
    expect(ast.file.getRelativePath('src/pet.ts', '/a/lib/client.ts')).toBe('../lib/client.ts')
    _cwd.mockReturnValue('/b')
    expect(ast.file.getRelativePath('src/pet.ts', '/a/lib/client.ts')).toBe('../../a/lib/client.ts')
  })
})

describe('text nodes', () => {
  it.each([
    { when: 'every line shares leading whitespace', input: '    foo\n      bar', expected: 'foo\n  bar' },
    { when: 'the text has interior blank lines', input: '  foo\n\n  bar', expected: 'foo\n\nbar' },
  ])('returns $expected when $when', ({ input, expected }) => {
    expect(print(ast.factory.createText(input))).toBe(expected)
  })
})

describe('function bodies', () => {
  const x = ast.factory.createText('const x = 1')
  const y = ast.factory.createText('const y = 2')
  const br = ast.factory.createBreak()

  it.each([
    { when: 'a break sits between nodes', nodes: [x, br, y], expected: 'function f() {\n  const x = 1\n\n  const y = 2\n}' },
    { when: 'breaks lead and trail the nodes', nodes: [br, x, br], expected: 'function f() {\n  const x = 1\n}' },
  ])('returns $expected when $when', ({ nodes, expected }) => {
    expect(printSource(ast.factory.createSource({ nodes: [ast.factory.createFunction({ name: 'f', nodes })] }))).toBe(expected)
  })
})

describe('JSDoc', () => {
  it.each([
    { when: 'comments holds only undefined', comments: [undefined], expected: 'const x = 1' },
    { when: 'a comment spans lines', comments: ['line one\nline two'], expected: '/**\n * line one\n * line two\n */\nconst x = 1' },
    { when: 'a comment contains */', comments: ['see */ here'], expected: '/**\n * see * / here\n */\nconst x = 1' },
  ])('returns $expected when $when', ({ comments, expected }) => {
    expect(print(ast.factory.createConst({ name: 'x', JSDoc: { comments }, nodes: [ast.factory.createText('1')] }))).toBe(expected)
  })
})

describe('Const nodes', () => {
  it('returns an as const declaration when asConst is set', () => {
    const node = ast.factory.createConst({
      name: 'pets',
      export: true,
      type: 'Pet[]',
      asConst: true,
      nodes: [ast.factory.createText('[]')],
    })
    expect(print(node)).toBe('export const pets: Pet[] = [] as const')
  })
})

describe('Type nodes', () => {
  it('returns an interface when syntax is interface', () => {
    const node = ast.factory.createType({ name: 'Pet', export: true, syntax: 'interface', nodes: [ast.factory.createText('{ id: number }')] })
    expect(print(node)).toBe('export interface Pet { id: number }')
  })
})

describe('Function nodes', () => {
  it('returns the generics, params and return type when they are set', () => {
    const node = ast.factory.createFunction({ name: 'getPet', generics: 'T extends string', params: 'value: T', returnType: 'T' })
    expect(print(node)).toBe('function getPet<T extends string>(value: T): T {}')
  })

  it('returns a Promise return type when async is set', () => {
    const node = ast.factory.createFunction({
      name: 'fetchPet',
      export: true,
      async: true,
      returnType: 'Pet',
    })
    expect(print(node)).toBe('export async function fetchPet(): Promise<Pet> {}')
  })

  it('returns a default export when default and export are set', () => {
    const node = ast.factory.createFunction({
      name: 'handler',
      default: true,
      export: true,
    })
    expect(print(node)).toBe('export default function handler() {}')
  })

  it('returns cumulative indentation when a function is nested', () => {
    const inner = ast.factory.createFunction({ name: 'inner', nodes: [ast.factory.createText('return 1')] })
    const node = ast.factory.createFunction({ name: 'outer', nodes: [inner] })
    expect(print(node)).toBe(['function outer() {', '  function inner() {', '    return 1', '  }', '}'].join('\n'))
  })
})

describe('ArrowFunction nodes', () => {
  it('returns the generics and a Promise return type when the function is async', () => {
    const node = ast.factory.createArrowFunction({ name: 'identity', generics: ['T'], params: 'value: T', returnType: 'T', async: true })
    expect(print(node)).toBe('const identity = async <T>(value: T): Promise<T> => {}')
  })

  it('returns an indented block body when nodes are set', () => {
    const node = ast.factory.createArrowFunction({
      name: 'getPet',
      nodes: [ast.factory.createText('return fetch("/pets")')],
    })
    expect(print(node)).toBe(['const getPet = () => {', '  return fetch("/pets")', '}'].join('\n'))
  })

  it('exports the const by name when default and export are set', () => {
    const node = ast.factory.createArrowFunction({
      name: 'double',
      default: true,
      export: true,
      params: 'n: number',
      singleLine: true,
      nodes: [ast.factory.createText('n * 2')],
    })
    expect(print(node)).toBe(['const double = (n: number) => n * 2', 'export default double'].join('\n'))
  })
})

describe('printSource', () => {
  it('returns nodes in DOM order when declarations and text nodes are interleaved', () => {
    const node = ast.factory.createSource({
      nodes: [
        ast.factory.createConst({ name: 'server', nodes: [ast.factory.createText('new McpServer()')] }),
        ast.factory.createText('server.registerTool("foo", {})'),
        ast.factory.createConst({ name: 'x', nodes: [ast.factory.createText('1')] }),
      ],
    })
    expect(printSource(node)).toBe(['const server = new McpServer()', '', 'server.registerTool("foo", {})', '', 'const x = 1'].join('\n'))
  })
})

describe('printImport', () => {
  it.each([
    {
      when: 'types and values mix',
      node: {
        names: [
          { name: 'Pet', space: 'type' as const },
          { name: 'petSchema', space: 'value' as const },
        ],
        path: './Pet.ts',
      },
      expected: "import { type Pet, petSchema } from './Pet.ts'",
    },
    { when: 'the path contains a quote', node: { names: [{ name: 'z' }], path: "./o'clock.ts" }, expected: "import { z } from './o\\'clock.ts'" },
  ])('returns $expected when $when', ({ node, expected }) => {
    expect(printImport(node)).toBe(expected)
  })
})

describe('printExport', () => {
  it.each([
    {
      when: 'the alias starts with a digit',
      node: { names: [{ name: '*', alias: '1pets' }], path: './1pets.ts' },
      expected: "export * as _1pets from './1pets.ts'",
    },
    {
      when: 'every name is a type',
      node: { names: [{ name: 'Pet', space: 'type' as const }], path: './Pet.ts' },
      expected: "export type { Pet } from './Pet.ts'",
    },
    {
      when: 'a named export has an alias',
      node: {
        names: [
          { name: 'Pet', alias: 'Animal', space: 'type' as const },
          { name: 'petSchema', space: 'value' as const },
        ],
        path: './Pet.ts',
      },
      expected: "export { type Pet as Animal, petSchema } from './Pet.ts'",
    },
  ])('returns $expected when $when', ({ node, expected }) => {
    expect(printExport(node)).toBe(expected)
  })
})
