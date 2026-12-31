import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { Const } from './components/Const.tsx'
import { File } from './components/File.tsx'
import { Function } from './components/Function.tsx'
import { Type } from './components/Type.tsx'
import { Schema } from './components/Schema.tsx'
import { Code } from './components/Code.tsx'
import { Raw } from './components/Raw.tsx'
import { Origin } from './components/Origin.tsx'
import { renderJsx } from './render-jsx.ts'
import type { KubbReactElement } from './kubb-react-element.ts'

describe('renderJsx', () => {
  it('maps Code and Raw onto source blocks with their barrel flags', () => {
    const files = renderJsx(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="petSchema" export>
          {'export const petSchema = z.object({})'}
        </Code>
        <Code name="petKey">{'const petKey = {}'}</Code>
        <Raw name="seed">{'faker.seed(1)'}</Raw>
      </File>,
    )

    const [type, key, seed] = files[0]!.sources
    expect(type).toMatchObject({ name: 'petSchema', export: true })
    expect(key).toMatchObject({ name: 'petKey', export: false })
    expect(seed).toMatchObject({ name: 'seed', export: false, space: 'value' })
    expect(ast.node.getText(seed!.nodes)).toBe('faker.seed(1)')
  })

  it('gives the sources inside an Origin its pointer, with the innermost Origin winning', () => {
    const files = renderJsx(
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

    const pointers = Object.fromEntries(files[0]!.sources.map((source) => [source.name, source.pointer]))
    expect(pointers).toStrictEqual({
      GetPetsResponses: '#/paths/~1pets/get',
      GetPetsStatus200: '#/paths/~1pets/get/responses/200',
      note: '#/paths/~1pets/get/responses/200',
    })
  })

  it('maps Function, Function.Arrow, and Const props onto code nodes', () => {
    const files = renderJsx(
      <File baseName="client.ts" path="src/client.ts">
        <Code name="getPet" export>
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
          <Function.Arrow export={false} default={false} async={false} name="double" generics="T" params="n: T" returnType="T" singleLine JSDoc={undefined}>
            {'n * 2'}
          </Function.Arrow>
          <Const export name="BASE_URL" type="string" asConst JSDoc={undefined}>
            {'"https://api.example.com"'}
          </Const>
        </Code>
      </File>,
    )

    expect(files[0]?.sources[0]?.nodes).toStrictEqual([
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
        JSDoc: undefined,
        nodes: [{ kind: 'Text', value: 'n * 2' }],
      },
      {
        kind: 'Const',
        name: 'BASE_URL',
        type: 'string',
        export: true,
        asConst: true,
        JSDoc: undefined,
        nodes: [{ kind: 'Text', value: '"https://api.example.com"' }],
      },
    ])
  })

  it('emits a Break node when a br element appears inside Code', () => {
    const files = renderJsx(
      <File baseName="a.ts" path="src/a.ts">
        <Code name="a">
          {'const a = 1'}
          <br />
          {'const b = 2'}
        </Code>
      </File>,
    )

    expect(files[0]?.sources[0]?.nodes).toStrictEqual([{ kind: 'Text', value: 'const a = 1' }, { kind: 'Break' }, { kind: 'Text', value: 'const b = 2' }])
  })

  it('throws when text appears outside Code and Raw', () => {
    expect(() =>
      renderJsx(
        <File baseName="bad.ts" path="src/bad.ts">
          {'stray text'}
        </File>,
      ),
    ).toThrow("[jsx] 'stray text' should be part of a <Code> or <Raw> component when using the <File/> component")
  })

  it('throws KUBB_RENDER_FAILED for an async component instead of dropping its files', () => {
    // Typed as a component on purpose: the type check refuses an async one, but plain JavaScript does not.
    const AsyncFile = (async () => <File baseName="pet.ts" path="src/pet.ts" />) as unknown as () => KubbReactElement

    expect(() => renderJsx(<AsyncFile />)).toThrow(
      expect.objectContaining({
        name: 'DiagnosticError',
        message: expect.stringContaining('does not support async components'),
        diagnostic: expect.objectContaining({ code: 'KUBB_RENDER_FAILED' }),
      }),
    )
  })

  it('names a React element from another JSX runtime', () => {
    const Foreign = () => ({ $$typeof: Symbol.for('react.transitional.element'), type: 'div', props: {} }) as never

    expect(() => renderJsx(<Foreign />)).toThrow('element from another JSX runtime (Symbol(react.transitional.element))')
    expect(() => renderJsx(<Foreign />)).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ help: expect.stringContaining('`kubb/jsx`') }) }),
    )
  })

  it('renders nested files inline when File has no baseName', () => {
    const files = renderJsx(
      <File>
        <File baseName="inner.ts" path="src/inner.ts" />
      </File>,
    )

    expect(files.map((file) => file.baseName)).toStrictEqual(['inner.ts'])
  })

  it('renders every file in a nested children array', () => {
    const children = [
      <File key="a" baseName="a.ts" path="src/a.ts" />,
      [<File key="b" baseName="b.ts" path="src/b.ts" />, [<File key="c" baseName="c.ts" path="src/c.ts" />]],
    ]
    const files = renderJsx(<>{children}</>)

    expect(files.map((file) => file.baseName)).toStrictEqual(['a.ts', 'b.ts', 'c.ts'])
  })
})

describe('Code as a source', () => {
  it('returns a Source node with the block attributes and text children', () => {
    const files = renderJsx(
      <File baseName="models.ts" path="src/models.ts">
        <Code name="Pet" export space="type">
          {'export type Pet = { id: number }'}
        </Code>
      </File>,
    )

    expect(files[0]?.sources[0]).toStrictEqual({
      kind: 'Source',
      name: 'Pet',
      space: 'type',
      export: true,
      nodes: [{ kind: 'Text', value: 'export type Pet = { id: number }' }],
    })
  })
})

describe('File copy', () => {
  it('returns a complete FileNode carrying the copy path when copy is set', () => {
    const files = renderJsx(<File baseName="client.ts" path="src/gen/.kubb/client.ts" copy="/abs/templates/client.ts" />)

    expect(files[0]).toStrictEqual({
      kind: 'File',
      id: expect.stringMatching(/^[0-9a-f]{64}$/),
      name: 'client',
      extname: '.ts',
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
  it('returns an Import node with the import attributes', () => {
    const files = renderJsx(
      <File baseName="client.ts" path="src/client.ts">
        <File.Import names={[{ name: 'Pet', space: 'type' }]} path="./models/pet" root="/src" />
        <Code name="p">{'const p: Pet = {}'}</Code>
      </File>,
    )

    expect(files[0]?.imports[0]).toStrictEqual({
      kind: 'Import',
      names: [{ name: 'Pet', space: 'type' }],
      path: './models/pet',
      root: '/src',
    })
  })
})

describe('Code', () => {
  it('infers the space from a Type child when space is not set', () => {
    const files = renderJsx(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="Pet" export>
          <Type export name="Pet">
            {'{ id: number }'}
          </Type>
        </Code>
      </File>,
    )

    expect(ast.file.getSpace(files[0]!.sources[0]!)).toBe('type')
  })
})

describe('File.Export', () => {
  it('returns an Export node with the export attributes', () => {
    const files = renderJsx(
      <File baseName="index.ts" path="src/index.ts">
        <File.Export names={[{ name: 'Pet', space: 'type' }]} path="./models/pet" />
        <Raw>{'// barrel'}</Raw>
      </File>,
    )

    expect(files[0]?.exports[0]).toStrictEqual({
      kind: 'Export',
      names: [{ name: 'Pet', space: 'type' }],
      path: './models/pet',
    })
  })

  it('registers a declaration placed directly under a file as its own source', () => {
    const wrapped = renderJsx(
      <File baseName="pet.ts" path="src/pet.ts">
        <Code name="petSchema" export>
          <Const export name="petSchema">
            {'z.object({})'}
          </Const>
        </Code>
        <Code name="Pet" export space="type">
          <Type export name="Pet">
            {'z.infer<typeof petSchema>'}
          </Type>
        </Code>
        <Code name="helper">
          <Function name="helper">{'return 1'}</Function>
        </Code>
      </File>,
    )

    const bare = renderJsx(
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

    expect(bare).toStrictEqual(wrapped)
  })

  it('renders a Schema with the imports its printer collected', () => {
    type P = ast.PrinterFactoryOptions<'zod', object, string>
    const collected: Array<ast.ImportNode> = []
    const print = (node: ast.SchemaNode) => {
      if (node.type !== 'string') return null
      collected.push(ast.factory.createImport({ names: [{ name: '*', alias: 'z' }], path: 'zod' }))
      return 'z.string()'
    }
    const printer: ast.Printer<P> = { name: 'zod', options: {}, transform: print, print, with: () => printer, drainImports: () => collected.splice(0) }

    const files = renderJsx(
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

    const file = files[0]!
    expect(file.imports).toMatchObject([{ kind: 'Import', names: [{ name: '*', alias: 'z' }], path: 'zod' }])
    expect(file.sources).toHaveLength(1)
    expect(file.sources[0]).toMatchObject({
      name: 'nameSchema',
      export: true,
      nodes: [{ kind: 'Const', nodes: [{ kind: 'Text', value: 'z.string()' }] }],
    })
  })

  it('renders a Schema whose printer returns an empty string', () => {
    type P = ast.PrinterFactoryOptions<'zod', object, string>
    const print = () => ''
    const printer: ast.Printer<P> = { name: 'zod', options: {}, transform: print, print, with: () => printer, drainImports: () => [] }
    const outputs: Array<string> = []

    const files = renderJsx(
      <File baseName="pet.ts" path="src/pet.ts">
        <Schema node={ast.factory.createSchema({ type: 'string' })} printer={printer}>
          {(code) => {
            outputs.push(code)
            return <Const name="emptySchema">{code}</Const>
          }}
        </Schema>
      </File>,
    )

    expect(outputs).toEqual([''])
    expect(files[0]!.sources).toMatchObject([{ name: 'emptySchema' }])
  })

  it('marks a bare default export with export and default', () => {
    const files = renderJsx(
      <File baseName="pet.ts" path="src/pet.ts">
        <Function export default name="getPet">
          {'return 1'}
        </Function>
      </File>,
    )

    expect(files[0]!.sources[0]).toMatchObject({ name: 'getPet', export: true, default: true })
  })
})
