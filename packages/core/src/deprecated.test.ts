import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import type { AdapterFactoryOptions } from './adapter.ts'
import { createAdapter } from './deprecated.ts'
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

const parserText = defineExtension({
  kind: 'parser',
  meta: { name: 'text', issues: 'https://example.com/issues' },
  build: ({ prefix = '' }: { prefix?: string }) => ({
    extNames: ['.txt'],
    parse: (file) => `${prefix}${file.baseName}`,
    print: (...nodes) => nodes.join('\n'),
  }),
})

const writer: Plugin = {
  name: 'writer',
  hooks: {
    'kubb:plugin:setup'(ctx) {
      for (const baseName of ['a.txt', 'b.json'] as const) ctx.injectFile({ baseName, path: `/gen/${baseName}`, sources: [], imports: [], exports: [] })
    },
  },
}

describe('extensions defined with build', () => {
  it('still build, and warn once per extension', async () => {
    const storage = memoryStorage()
    const { diagnostics } = await createKubb({
      input: 'openapi: 3.1.0',
      root: '/',
      output: { path: 'gen' },
      adapter: adapterText(),
      parsers: [parserText({ prefix: '# ' })],
      plugins: [writer],
      storage,
    }).safeBuild()

    await expect(storage.readItem('/gen/a.txt')).resolves.toContain('# a.txt')
    expect(diagnostics.filter(Diagnostics.isProblem)).toStrictEqual([
      {
        code: 'KUBB_DEPRECATED',
        severity: 'warning',
        message: 'Adapter "text" uses APIs that Kubb v6 removes: `build`.',
        help: 'Update "text". If its latest version still warns, report it to its maintainers. To fix the adapter itself, define `match` and `parse` instead of `build`.',
      },
      {
        code: 'KUBB_DEPRECATED',
        severity: 'warning',
        message: 'Parser "text" uses APIs that Kubb v6 removes: `build`, `extNames`.',
        help: 'Update "text". If its latest version still warns, report it at https://example.com/issues. To fix the parser itself, move what `build` returns to the definition, and replace `extNames` with `match`.',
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
