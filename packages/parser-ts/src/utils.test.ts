import { ast } from '@kubb/ast'
import { describe, expect, it, vi } from 'vitest'
import { print as printFragments, printExport, printImport, printSource, resolveOutputPath } from './utils.ts'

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
    { when: 'the text is already at column zero', input: 'foo\n  bar', expected: 'foo\n  bar' },
    { when: 'the text has interior blank lines', input: '  foo\n\n  bar', expected: 'foo\n\nbar' },
    { when: 'the text is whitespace only', input: '   \n  ', expected: '' },
    { when: 'the indent uses tabs', input: '\t\tfoo\n\t\t\tbar', expected: 'foo\n\tbar' },
  ])('returns $expected when $when', ({ input, expected }) => {
    expect(print(ast.factory.createText(input))).toBe(expected)
  })
})

describe('function bodies', () => {
  const x = ast.factory.createText('const x = 1')
  const y = ast.factory.createText('const y = 2')
  const br = ast.factory.createBreak()

  it.each([
    { when: 'nodes follow each other', nodes: [x, y], expected: 'function f() {\n  const x = 1\n  const y = 2\n}' },
    { when: 'a break sits between nodes', nodes: [x, br, y], expected: 'function f() {\n  const x = 1\n\n  const y = 2\n}' },
    { when: 'breaks lead and trail the nodes', nodes: [br, x, br], expected: 'function f() {\n  const x = 1\n}' },
  ])('returns $expected when $when', ({ nodes, expected }) => {
    expect(printSource(ast.factory.createSource({ nodes: [ast.factory.createFunction({ name: 'f', nodes })] }))).toBe(expected)
  })
})

describe('JSDoc', () => {
  it.each([
    { when: 'comments holds only undefined', comments: [undefined], expected: 'const x = 1' },
    {
      when: 'there are several comments',
      comments: ['@description A pet', '@deprecated'],
      expected: '/**\n * @description A pet\n * @deprecated\n */\nconst x = 1',
    },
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
  it.each([
    { syntax: undefined, expected: 'export type Pet = { id: number }' },
    { syntax: 'interface' as const, expected: 'export interface Pet { id: number }' },
  ])('returns `$expected` for syntax $syntax', ({ syntax, expected }) => {
    expect(print(ast.factory.createType({ name: 'Pet', export: true, syntax, nodes: [ast.factory.createText('{ id: number }')] }))).toBe(expected)
  })
})

describe('Function nodes', () => {
  it.each([
    { when: 'generics is an array', node: { generics: ['T'], params: 'value: T', returnType: 'T' }, expected: 'function getPet<T>(value: T): T {}' },
    {
      when: 'generics is a string',
      node: { generics: 'T extends string', params: 'value: T', returnType: 'T' },
      expected: 'function getPet<T extends string>(value: T): T {}',
    },
  ])('returns $expected when $when', ({ node, expected }) => {
    expect(print(ast.factory.createFunction({ name: 'getPet', ...node }))).toBe(expected)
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
  it.each([
    {
      when: 'the function is single-line',
      node: { singleLine: true, nodes: [ast.factory.createText('value')] },
      expected: 'const identity = <T>(value: T): T => value',
    },
    { when: 'the function is async', node: { async: true }, expected: 'const identity = async <T>(value: T): Promise<T> => {}' },
  ])('returns $expected when generics are set and $when', ({ node, expected }) => {
    expect(print(ast.factory.createArrowFunction({ name: 'identity', generics: ['T'], params: 'value: T', returnType: 'T', ...node }))).toBe(expected)
  })

  it('returns an indented block body when nodes are set', () => {
    const node = ast.factory.createArrowFunction({
      name: 'getPet',
      nodes: [ast.factory.createText('return fetch("/pets")')],
    })
    expect(print(node)).toBe(['const getPet = () => {', '  return fetch("/pets")', '}'].join('\n'))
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
    { when: 'names are named members', node: { names: [{ name: 'z' }], path: './zod.ts' }, expected: "import { z } from './zod.ts'" },
    {
      when: 'a name is aliased',
      node: { names: [{ name: 'fakerDE', alias: 'faker' }], path: '@faker-js/faker' },
      expected: "import { fakerDE as faker } from '@faker-js/faker'",
    },
    {
      when: 'the name is the default export',
      node: { names: [{ name: 'default', alias: 'client' }], path: '@kubb/plugin-axios/clients/axios' },
      expected: "import client from '@kubb/plugin-axios/clients/axios'",
    },
    { when: 'the name is the whole module', node: { names: [{ name: '*', alias: 'z' }], path: 'zod' }, expected: "import * as z from 'zod'" },
    {
      when: 'every name is a type',
      node: { names: [{ name: 'Pet', space: 'type' as const }], path: './Pet.ts' },
      expected: "import type { Pet } from './Pet.ts'",
    },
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
      when: 'names are named members',
      node: { names: [{ name: 'Pet' }, { name: 'Order' }], path: './models.ts' },
      expected: "export { Pet, Order } from './models.ts'",
    },
    { when: 'the name is *', node: { names: [{ name: '*' }], path: './utils.ts' }, expected: "export * from './utils.ts'" },
    { when: '* has an alias', node: { names: [{ name: '*', alias: 'utils' }], path: './utils.ts' }, expected: "export * as utils from './utils.ts'" },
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

describe('print', () => {
  it('joins string fragments with a newline', () => {
    expect(printFragments('type A = string', 'type B = number')).toBe('type A = string\ntype B = number')
  })

  it('asks for a TypeScript with the compiler API when it gets a compiler node and none is installed', () => {
    expect(() => printFragments({ kind: 1 })).toThrow('needs `typescript` 5 or 6')
    expect(() => printFragments({ kind: 1 })).toThrow(
      expect.objectContaining({ name: 'DiagnosticError', diagnostic: expect.objectContaining({ code: 'KUBB_MODULE_NOT_FOUND' }) }),
    )
  })

  it('keeps the load error of a TypeScript that is installed but broken', async () => {
    vi.resetModules()
    vi.doMock('node:module', async (importOriginal) => {
      const original = await importOriginal<typeof import('node:module')>()
      const broken = Object.assign(
        () => {
          throw new SyntaxError('Unexpected token in typescript.js')
        },
        { resolve: (name: string) => name },
      )
      return { ...original, createRequire: () => broken }
    })
    try {
      const { print } = await import('./utils.ts')
      expect(() => print({ kind: 1 })).toThrow(
        expect.objectContaining({
          message: expect.stringContaining('TypeScript failed to load: Unexpected token in typescript.js'),
          cause: expect.any(SyntaxError),
        }),
      )
    } finally {
      vi.doUnmock('node:module')
      vi.resetModules()
    }
  })

  it('falls back to @typescript/typescript6 when loading typescript throws null', async () => {
    vi.resetModules()
    vi.doMock('node:module', async (importOriginal) => {
      const original = await importOriginal<typeof import('node:module')>()
      const typescript6 = {
        createPrinter: () => ({ printList: () => 'type A = string' }),
        createSourceFile: () => ({}),
        factory: { createNodeArray: (nodes: unknown) => nodes },
        NewLineKind: { LineFeed: 1 },
        ScriptTarget: { ES2022: 9 },
        ScriptKind: { TSX: 4 },
        ListFormat: { MultiLine: 1 },
      }
      const load = Object.assign(
        (name: string) => {
          if (name === 'typescript') throw null
          return typescript6
        },
        { resolve: (name: string) => name },
      )
      return { ...original, createRequire: () => load }
    })
    try {
      const { print } = await import('./utils.ts')
      using _warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})

      expect(print({ kind: 1 })).toBe('type A = string')
    } finally {
      vi.doUnmock('node:module')
      vi.resetModules()
    }
  })

  it('emits a deprecation warning when it gets a compiler node', () => {
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})

    expect(() => printFragments({ kind: 1 })).toThrow()
    expect(emitWarning).toHaveBeenCalledWith(expect.stringContaining('deprecated'), { type: 'DeprecationWarning', code: 'KUBB_PRINT_TS_NODE' })

    emitWarning.mockRestore()
  })
})

describe('resolveOutputPath', () => {
  it.each([
    { path: './pet.ts', extname: undefined, expected: './pet' },
    { path: './pet.ts', extname: '.js', expected: './pet.js' },
    { path: './pet.schema.ts', extname: undefined, expected: './pet.schema' },
    { path: './pet.schema', extname: undefined, expected: './pet.schema' },
    { path: './data.json', extname: undefined, expected: './data.json' },
    { path: './pet', extname: '.js', expected: './pet' },
  ])('rewrites $path to $expected', ({ path, extname, expected }) => {
    expect(resolveOutputPath(path, extname, true)).toBe(expected)
  })

  it('keeps a package specifier', () => {
    expect(resolveOutputPath('zod.ts', undefined, false)).toBe('zod.ts')
  })
})
