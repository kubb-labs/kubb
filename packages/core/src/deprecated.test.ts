import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import type { AdapterFactoryOptions } from './adapter.ts'
import { createAdapter, defineParser, parsersExtension } from './deprecated.ts'
import { Diagnostics } from './diagnostics.ts'
import { defineExtension } from './extension.ts'
import { createKubb } from './kubb.ts'
import type { Plugin } from './plugin.ts'
import { memoryStorage } from './storages/memoryStorage.ts'

type AdapterText = AdapterFactoryOptions<'text', { strict?: boolean }, { mode: 'strict' | 'loose' }, string>

const adapterText = defineExtension<AdapterText>({
  kind: 'adapter',
  meta: { name: 'text' },
  setup: ({ strict = true }) => ({ mode: strict ? 'strict' : 'loose' }),
  build({ mode }) {
    let document: string | null = null

    return {
      get document() {
        return document
      },
      async parse() {
        document = mode

        return { node: ast.factory.createInput(), document }
      },
      async validate() {},
    }
  },
})

const writer: Plugin = {
  name: 'writer',
  hooks: {
    'kubb:plugin:setup'(ctx) {
      for (const baseName of ['a.txt', 'b.json'] as const) {
        ctx.injectFile({
          baseName,
          path: `/gen/${baseName}`,
          sources: [ast.factory.createSource({ nodes: [ast.factory.createText(baseName)] })],
          imports: [],
          exports: [],
        })
      }
    },
  },
}

describe('extensions defined with build', () => {
  it('still builds, and warns once', async () => {
    const storage = memoryStorage()
    const { diagnostics } = await createKubb({
      input: 'openapi: 3.1.0',
      root: '/',
      output: { path: 'gen' },
      adapter: adapterText(),
      plugins: [writer],
      storage,
    }).safeBuild()

    await expect(storage.readItem('/gen/a.txt')).resolves.toBe('a.txt')
    expect(diagnostics.filter(Diagnostics.isProblem)).toStrictEqual([
      {
        code: 'KUBB_DEPRECATED',
        severity: 'warning',
        message: 'Adapter "text" uses APIs that Kubb v6 removes: `build`.',
        help: 'Update "text". If its latest version still warns, report it to its maintainers. To fix the adapter itself, define `match` and `parse` instead of `build`.',
      },
    ])
  })

  it('keeps the statics, the getters and the raw options of an adapter', async () => {
    const adapter = adapterText({ strict: false })
    expect({ ...adapterText }).toStrictEqual({ kind: 'adapter', meta: { name: 'text' } })
    expect(adapter).toMatchObject({ name: 'text', options: { strict: false }, document: null })

    await adapter.parse({ type: 'data', data: '' })
    expect(adapter.document).toBe('loose')
  })

  it('returns the last document and sources with a node that parse returned by itself', async () => {
    const node = ast.factory.createInput()
    const adapter = createAdapter({
      meta: { name: 'bare' },
      build: () => ({ document: 'spec', sources: ['/spec.txt'], parse: () => node as never, validate: async () => {} }),
    })()

    await expect(adapter.parse({ type: 'data', data: '' })).resolves.toStrictEqual({ node, document: 'spec', sources: ['/spec.txt'] })
  })
})

describe('parsersExtension', () => {
  it('merges each parser extension in order, so a later parser wins', () => {
    const parsers = [{ options: { extension: { '.ts': '.js' } as const } }, () => ({ options: { extension: { '.ts': '.ts', '.tsx': '.js' } as const } })]

    expect(parsersExtension(parsers)).toEqual({ '.ts': '.ts', '.tsx': '.js' })
  })

  it('reads a Map of parsers', () => {
    expect(parsersExtension(new Map([['.ts', { options: { extension: { '.ts': '.ts' } as const } }]]))).toEqual({ '.ts': '.ts' })
  })

  it('returns undefined when no parser sets an extension', () => {
    expect(parsersExtension([{ kind: 'parser' }])).toBeUndefined()
    expect(parsersExtension(undefined)).toBeUndefined()
  })
})

describe('defineExtension with kind parser', () => {
  // The shape `@kubb/parser-ts` 5.45 defines its parsers with.
  const parserTs = defineExtension({
    kind: 'parser',
    meta: { name: 'typescript' },
    setup({ extension = { '.ts': '' } }: { extension?: Record<`.${string}`, `.${string}` | ''> }) {
      this.setOptions({ extension })
    },
    match: (file) => file.extname === '.ts',
    parse: (file, { options }) => `${file.baseName} ${JSON.stringify(options.extension)}`,
  })
  const file = ast.factory.createFile({ path: '/src/a.ts', baseName: 'a.ts', sources: [] })

  it('returns a factory whose parser parses with the options its setup resolved', () => {
    expect(parserTs.kind).toBe('parser')
    expect(parserTs().parse?.(file)).toBe('a.ts {".ts":""}')
    expect(parserTs({ extension: { '.ts': '.js' } }).parse?.(file)).toBe('a.ts {".ts":".js"}')
  })

  it('passes the extension the user set to output.extension, and leaves the default to Kubb', () => {
    expect(
      createKubb({ input: { path: './a.yaml' }, output: { path: './gen' }, parsers: [parserTs({ extension: { '.ts': '.ts' } })] }).config.output.extension,
    ).toEqual({ '.ts': '.ts' })
    expect(createKubb({ input: { path: './a.yaml' }, output: { path: './gen' }, parsers: [parserTs] }).config.output.extension).toBeUndefined()
  })
})

describe('defineParser', () => {
  it('builds a parser that matches its extNames, and defineExtension takes the build form too', () => {
    const definition = { meta: { name: 'md' }, build: () => ({ extNames: ['.md'], parse: (file: { baseName: string }) => file.baseName }) }
    const file = ast.factory.createFile({ path: '/src/a.md', baseName: 'a.md', sources: [] })

    for (const parser of [defineParser(definition)(), defineExtension({ kind: 'parser', ...definition })()]) {
      expect(parser.match?.(file)).toBe(true)
      expect(parser.parse?.(file)).toBe('a.md')
    }
  })
})
