import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { Const } from './components/js/Const.tsx'
import { File } from './components/File.tsx'
import { Function } from './components/js/Function.tsx'
import { Type } from './components/js/Type.tsx'
import { Schema } from './components/Schema.tsx'
import { Code } from './components/Code.tsx'
import { Raw } from './components/Raw.tsx'
import { Origin } from './components/Origin.tsx'
import { jsxRenderer } from './jsxRenderer.ts'
import type { KubbReactElement } from './types.ts'

describe('jsxRenderer', () => {
  it('maps Code and Raw onto source blocks with their barrel flags', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="petSchema" export>
          {'export const petSchema = z.object({})'}
        </Code>
        <Code name="petKey">{'const petKey = {}'}</Code>
        <Raw name="seed">{'faker.seed(1)'}</Raw>
      </File>,
    )

    const [type, key, seed] = renderer.files[0]!.sources
    expect(type).toMatchObject({ name: 'petSchema', export: true })
    expect(key).toMatchObject({ name: 'petKey', export: false })
    expect(seed).toMatchObject({ name: 'seed', export: false, isTypeOnly: false })
    expect(ast.node.getText(seed!.nodes)).toBe('faker.seed(1)')
  })

  it('gives the sources inside an Origin its pointer, with the innermost Origin winning', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="getPets.ts" path="src/getPets.ts">
        <Origin pointer="#/paths/~1pets/get">
          <Code name="GetPetsResponses">{'export type GetPetsResponses = {}'}</Code>
          <Origin pointer="#/paths/~1pets/get/responses/200">
            <Code name="GetPetsStatus200">{'export type GetPetsStatus200 = {}'}</Code>
            <Raw name="note">{'// 200'}</Raw>
          </Origin>
        </Origin>
      </File>,
    )

    const pointers = Object.fromEntries(renderer.files[0]!.sources.map((source) => [source.name, source.pointer]))
    expect(pointers).toStrictEqual({
      GetPetsResponses: '#/paths/~1pets/get',
      GetPetsStatus200: '#/paths/~1pets/get/responses/200',
      note: '#/paths/~1pets/get/responses/200',
    })
  })

  it('maps Function, Function.Arrow, and Const props onto code nodes', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="client.ts" path="src/client.ts">
        <File.Source name="getPet" isExportable>
          <Function
            export
            default={false}
            async
            name="getPet"
            generics={['T', 'U']}
            params="id: T"
            returnType="Promise<U>"
            JSDoc={{ comments: ['@description Fetch a pet'] }}
          >
            {'return fetch(id)'}
          </Function>
          <Function.Arrow export={false} default={false} async={false} name="double" generics="T" params="n: T" returnType="T" singleLine JSDoc={null}>
            {'n * 2'}
          </Function.Arrow>
          <Const export name="BASE_URL" type="string" asConst JSDoc={null}>
            {'"https://api.example.com"'}
          </Const>
        </File.Source>
      </File>,
    )

    expect(renderer.files[0]?.sources[0]?.nodes).toStrictEqual([
      {
        kind: 'Function',
        name: 'getPet',
        params: 'id: T',
        export: true,
        default: false,
        async: true,
        generics: ['T', 'U'],
        returnType: 'Promise<U>',
        JSDoc: { comments: ['@description Fetch a pet'] },
        nodes: [{ kind: 'Text', value: 'return fetch(id)' }],
      },
      {
        kind: 'ArrowFunction',
        name: 'double',
        params: 'n: T',
        export: false,
        default: false,
        async: false,
        generics: 'T',
        returnType: 'T',
        singleLine: true,
        JSDoc: null,
        nodes: [{ kind: 'Text', value: 'n * 2' }],
      },
      {
        kind: 'Const',
        name: 'BASE_URL',
        type: 'string',
        export: true,
        asConst: true,
        JSDoc: null,
        nodes: [{ kind: 'Text', value: '"https://api.example.com"' }],
      },
    ])
  })

  it('emits a Break node when a br element appears inside File.Source', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="a.ts" path="src/a.ts">
        <File.Source>
          {'const a = 1'}
          <br />
          {'const b = 2'}
        </File.Source>
      </File>,
    )

    expect(renderer.files[0]?.sources[0]?.nodes).toStrictEqual([
      { kind: 'Text', value: 'const a = 1' },
      { kind: 'Break' },
      { kind: 'Text', value: 'const b = 2' },
    ])
  })

  it('keeps the pointer a File.Source carries back to the input', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <File.Source name="Pet" pointer="#/components/schemas/Pet" isExportable>
          {'export type Pet = { id: number }'}
        </File.Source>
      </File>,
    )

    expect(renderer.files[0]?.sources[0]).toMatchObject({ name: 'Pet', pointer: '#/components/schemas/Pet' })
  })

  it('throws when text appears outside File.Source', async () => {
    const renderer = jsxRenderer()

    await expect(
      renderer.render(
        <File baseName="bad.ts" path="src/bad.ts">
          {'stray text'}
        </File>,
      ),
    ).rejects.toThrow("[jsx] 'stray text' should be part of a <Code> or <Raw> component when using the <File/> component")
  })

  it('keeps the code inside an Origin in a declaration body', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Const name="pet">
          <Origin pointer="#/components/schemas/Pet">{'{}'}</Origin>
        </Const>
      </File>,
    )

    expect(ast.node.getText(renderer.files[0]!.sources[0]!.nodes)).toBe('{}')
  })

  it.each([
    { title: 'a Code', child: <Code name="inner">{'1'}</Code>, tag: 'kubb-code' },
    { title: 'a Raw', child: <Raw>{'1'}</Raw>, tag: 'kubb-raw' },
    { title: 'a File.Import', child: <File.Import name="z" path="zod" />, tag: 'kubb-import' },
  ])('throws KUBB_RENDER_FAILED for $title inside a Function body instead of dropping it', async ({ child, tag }) => {
    const renderer = jsxRenderer()

    await expect(
      renderer.render(
        <File baseName="pet.ts" path="src/pet.ts">
          <Function name="pet">{child}</Function>
        </File>,
      ),
    ).rejects.toThrow(`<${tag}> cannot be part of a code body`)
  })

  it('throws KUBB_RENDER_FAILED for an async component instead of dropping its files', async () => {
    const renderer = jsxRenderer()
    // Typed as a component on purpose: the type check refuses an async one, but plain JavaScript does not.
    const AsyncFile = (async () => <File baseName="pet.ts" path="src/pet.ts" />) as unknown as () => KubbReactElement

    await expect(renderer.render(<AsyncFile />)).rejects.toMatchObject({
      name: 'DiagnosticError',
      message: expect.stringContaining('does not support async components'),
      diagnostic: { code: 'KUBB_RENDER_FAILED' },
    })
  })

  it('names a React element from another JSX runtime', async () => {
    const renderer = jsxRenderer()
    const Foreign = () => ({ $$typeof: Symbol.for('react.transitional.element'), type: 'div', props: {} }) as never

    await expect(renderer.render(<Foreign />)).rejects.toThrow('element from another JSX runtime (Symbol(react.transitional.element))')
  })

  it('renders nested files inline when File has no baseName', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File>
        <File baseName="inner.ts" path="src/inner.ts" />
      </File>,
    )

    expect(renderer.files.map((file) => file.baseName)).toStrictEqual(['inner.ts'])
  })

  it('renders every file in a nested children array', async () => {
    const renderer = jsxRenderer()
    const files = [
      <File key="a" baseName="a.ts" path="src/a.ts" />,
      [<File key="b" baseName="b.ts" path="src/b.ts" />, [<File key="c" baseName="c.ts" path="src/c.ts" />]],
    ]
    await renderer.render(<>{files}</>)

    expect(renderer.files.map((file) => file.baseName)).toStrictEqual(['a.ts', 'b.ts', 'c.ts'])
  })
})

describe('File.Source', () => {
  it('returns a Source node with the block attributes and text children', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="models.ts" path="src/models.ts">
        <File.Source name="Pet" isExportable isIndexable isTypeOnly>
          {'export type Pet = { id: number }'}
        </File.Source>
      </File>,
    )

    expect(renderer.files[0]?.sources[0]).toStrictEqual({
      kind: 'Source',
      name: 'Pet',
      isTypeOnly: true,
      export: true,
      nodes: [{ kind: 'Text', value: 'export type Pet = { id: number }' }],
    })
  })
})

describe('File copy', () => {
  it('returns a file node carrying the copy path when copy is set', async () => {
    const renderer = jsxRenderer()
    await renderer.render(<File baseName="client.ts" path="src/gen/.kubb/client.ts" copy="/abs/templates/client.ts" />)

    expect(renderer.files[0]).toStrictEqual({
      baseName: 'client.ts',
      path: 'src/gen/.kubb/client.ts',
      meta: {},
      banner: undefined,
      footer: undefined,
      copy: '/abs/templates/client.ts',
      inline: undefined,
      sources: [],
      exports: [],
      imports: [],
    })
  })
})

describe('File.Import', () => {
  it('returns an Import node with the import attributes', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="client.ts" path="src/client.ts">
        <File.Import name={['Pet']} path="./models/pet" isTypeOnly root="/src" />
        <File.Source>{'const p: Pet = {}'}</File.Source>
      </File>,
    )

    expect(renderer.files[0]?.imports[0]).toStrictEqual({
      kind: 'Import',
      name: ['Pet'],
      path: './models/pet',
      root: '/src',
      isTypeOnly: true,
      isNameSpace: false,
    })
  })

  it('keeps names and fills in the deprecated fields', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="client.ts" path="src/client.ts">
        <File.Import names={[{ name: '*', alias: 'z', space: 'value' }]} path="zod" />
      </File>,
    )

    expect(renderer.files[0]?.imports[0]).toMatchObject({ names: [{ name: '*', alias: 'z', space: 'value' }], name: 'z', isNameSpace: true, isTypeOnly: false })
  })
})

describe('Code', () => {
  it('passes space to the source', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="Pet" export space="type">
          {'export type Pet = { id: number }'}
        </Code>
      </File>,
    )

    expect(ast.file.getSpace(renderer.files[0]!.sources[0]!)).toBe('type')
  })

  it('infers the space from a Type child when neither space nor isTypeOnly is set', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="Pet" export>
          <Type export name="Pet">
            {'{ id: number }'}
          </Type>
        </Code>
      </File>,
    )

    expect(ast.file.getSpace(renderer.files[0]!.sources[0]!)).toBe('type')
  })
})

describe('File.Export', () => {
  it('returns an Export node with the export attributes', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="index.ts" path="src/index.ts">
        <File.Export name={['Pet']} path="./models/pet" isTypeOnly asAlias />
        <File.Source>{'// barrel'}</File.Source>
      </File>,
    )

    expect(renderer.files[0]?.exports[0]).toStrictEqual({
      kind: 'Export',
      name: ['Pet'],
      path: './models/pet',
      isTypeOnly: true,
      asAlias: true,
    })
  })

  it('registers a declaration placed directly under a file as its own source', async () => {
    const wrapped = jsxRenderer()
    await wrapped.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <File.Source name="petSchema" isExportable isIndexable>
          <Const export name="petSchema">
            {'z.object({})'}
          </Const>
        </File.Source>
        <File.Source name="Pet" isExportable isIndexable isTypeOnly>
          <Type export name="Pet">
            {'z.infer<typeof petSchema>'}
          </Type>
        </File.Source>
        <File.Source name="helper">
          <Function name="helper">{'return 1'}</Function>
        </File.Source>
      </File>,
    )

    const bare = jsxRenderer()
    await bare.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Const export name="petSchema">
          {'z.object({})'}
        </Const>
        <Type export name="Pet">
          {'z.infer<typeof petSchema>'}
        </Type>
        <Function name="helper">{'return 1'}</Function>
      </File>,
    )

    expect(bare.files).toStrictEqual(wrapped.files)
  })

  it('renders a Schema with the imports its printer collected', async () => {
    type P = ast.PrinterFactoryOptions<'zod', object, string>
    const collected: Array<ast.ImportNode> = []
    const print = (node: ast.SchemaNode) => {
      if (node.type !== 'string') return null
      collected.push(ast.factory.createImport({ name: 'z', path: 'zod', isNameSpace: true }))
      return 'z.string()'
    }
    const printer: ast.Printer<P> = { name: 'zod', options: {}, transform: print, print, with: () => printer, drainImports: () => collected.splice(0) }

    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Schema node={ast.factory.createSchema({ type: 'string' })} printer={printer}>
          {(code) => (
            <Const export name="nameSchema">
              {code}
            </Const>
          )}
        </Schema>
        <Schema node={ast.factory.createSchema({ type: 'number' })} printer={printer}>
          {(code) => <Const name="unused">{code}</Const>}
        </Schema>
      </File>,
    )

    const file = renderer.files[0]!
    expect(file.imports).toMatchObject([{ kind: 'Import', name: 'z', path: 'zod', isNameSpace: true }])
    expect(file.sources).toHaveLength(1)
    expect(file.sources[0]).toMatchObject({
      name: 'nameSchema',
      export: true,
      nodes: [{ kind: 'Const', nodes: [{ kind: 'Text', value: 'z.string()' }] }],
    })
  })

  it('keeps a deprecated isTypeOnly a printer sets over an import built with names', async () => {
    type P = ast.PrinterFactoryOptions<'zod', object, string>
    const pet = ast.factory.createImport({ names: [{ name: 'Pet' }], path: './Pet.ts' })
    const collected: Array<ast.ImportNode> = []
    const print = () => {
      collected.push({ ...pet, isTypeOnly: true })
      return 'z.custom<Pet>()'
    }
    const printer: ast.Printer<P> = { name: 'zod', options: {}, transform: print, print, with: () => printer, drainImports: () => collected.splice(0) }

    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Schema node={ast.factory.createSchema({ type: 'string' })} printer={printer}>
          {(code) => <Const name="petSchema">{code}</Const>}
        </Schema>
      </File>,
    )

    expect(renderer.files[0]!.imports).toMatchObject([{ names: [{ name: 'Pet', space: 'type' }], path: './Pet.ts' }])
  })

  it('marks a bare default export with export and default', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Function export default name="getPet">
          {'return 1'}
        </Function>
      </File>,
    )

    expect(renderer.files[0]!.sources[0]).toMatchObject({ name: 'getPet', export: true, default: true })
  })

  it('marks a File set as inline', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts" inline>
        <Type export name="Pet">
          {'{ id: number }'}
        </Type>
      </File>,
    )

    expect(renderer.files[0]).toMatchObject({ inline: true })
  })

  it('uses the body of an inline declaration as its expression', async () => {
    const renderer = jsxRenderer()
    await renderer.render(
      <File baseName="pet.ts" path="src/pet.ts">
        <Type export name="Pet" inline>
          {'{ id: number }'}
        </Type>
      </File>,
    )

    const [source] = renderer.files[0]!.sources
    expect(source).toMatchObject({ name: 'Pet', inline: { expression: '{ id: number }' }, isTypeOnly: true })
    expect(source!.nodes?.[0]).not.toHaveProperty('inline')
  })
})
