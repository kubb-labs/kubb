import { fileURLToPath } from 'node:url'
import { ast, defineExtension, defineSchemaRule, macroRootEnums } from '@kubb/kit'
import type { AdapterType } from '@kubb/kit'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'

type Options = { prefix?: string }
type Channel = { address: string }
type Spec = { asyncapi: string; channels: Record<string, Channel> }
type AdapterEvents = AdapterType<'events', Options, Required<Options>, Spec>

const spec = {
  asyncapi: '3.0.0',
  channels: { orders: { address: 'orders/{id}' }, alias: { $ref: '#/channels/orders' } },
}
const meta = { name: 'events' } as const

const adapterEvents = defineExtension<AdapterEvents>({
  kind: 'adapter',
  meta,
  match: (value) => 'asyncapi' in value,
  setup: ({ prefix = '' }) => ({ prefix }),
  parse: ({ document, options }) => ({
    schemas: document
      .entries<Channel>('#/channels')
      .map(({ key, pointer }) => ast.factory.createSchema({ type: 'enum', name: `${options.prefix}${key}`, enumValues: [key], pointer })),
  }),
})

describe('defineExtension with match and parse', () => {
  it('builds the tree from the lists parse returns, with the refs of a map followed', async () => {
    const { node, document } = await adapterEvents({ prefix: 'on-' }).parse({ type: 'data', data: JSON.stringify(spec) })

    expect(node.schemas.map(({ name, pointer }) => ({ name, pointer }))).toStrictEqual([
      { name: 'on-orders', pointer: '#/channels/orders' },
      { name: 'on-alias', pointer: '#/channels/orders' },
    ])
    expect(document).toStrictEqual(spec)
    expectTypeOf(document).toEqualTypeOf<Spec | null>()
  })

  it('converts the schemas of `schemas.add` with `rules`, and keeps the schema of parse over an added one with its name', async () => {
    const adapterMessages = defineExtension({
      kind: 'adapter',
      meta,
      match: (value) => 'asyncapi' in value,
      rules: () => [
        defineSchemaRule<{ kind: 'string' | 'integer' }>({ match: () => true, convert: ({ schema }) => ast.factory.createSchema({ type: schema.kind }) }),
      ],
      parse({ document, schemas }) {
        for (const { key, value, pointer } of document.entries('#/components/messages')) schemas.add({ name: key, schema: value, pointer })
        return { schemas: [ast.factory.createSchema({ type: 'boolean', name: 'Ping' }), ast.factory.createSchema({ type: 'string', name: 'Own' })] }
      },
    })
    const messages = { Ping: { kind: 'string' }, Count: { kind: 'integer' } }
    const { node } = await adapterMessages().parse({ type: 'data', data: { asyncapi: '3.0.0', components: { messages } } })

    expect(node.schemas.map(({ name, type }) => ({ name, type }))).toStrictEqual([
      { name: 'Ping', type: 'boolean' },
      { name: 'Own', type: 'string' },
      { name: 'Count', type: 'integer' },
    ])
  })

  it.each([
    ['match returns false', { openapi: '3.1.0' }],
    ['the input is not an object', 'just text\non two lines'],
  ])('stops with KUBB_INVALID_DOCUMENT when %s', async (_title, data) => {
    await expect(adapterEvents().parse({ type: 'data', data })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_INVALID_DOCUMENT' } })
  })

  it('keeps the options of the user, and exposes their macros', () => {
    const options = { macros: [macroRootEnums] }

    expect(adapterEvents(options)).toMatchObject({ name: 'events', meta, options, macros: [macroRootEnums] })
    expect(adapterEvents().options).toStrictEqual({})
  })

  it('reads another format with read, and has no locate for it', async () => {
    const adapterLines = defineExtension({
      kind: 'adapter',
      meta: { name: 'lines' },
      read: (text) => (text.startsWith('!') ? JSON.parse(text) : { names: text.split('\n') }),
      match: (value) => 'names' in value,
      parse: ({ document }) => ({
        schemas: document.resolve<Array<string>>('#/names')!.value.map((name) => ast.factory.createSchema({ type: 'string', name })),
      }),
    })()
    const { node } = await adapterLines.parse({ type: 'data', data: 'a\nb' })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['a', 'b'])
    expect(adapterLines.locate).toBeUndefined()
    await expect(adapterLines.parse({ type: 'data', data: '!' })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_INVALID_DOCUMENT' } })
  })

  it('awaits an async read and upgrade, and reports a failed read', async () => {
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      read: async (text) => JSON.parse(text),
      match(value) {
        return this.meta.name === meta.name && 'names' in value
      },
      upgrade: async ({ names }) => ({ list: names }),
      parse: ({ document }) => ({
        schemas: document.resolve<Array<string>>('#/list')!.value.map((name) => ast.factory.createSchema({ type: 'string', name })),
      }),
    })()
    const { node } = await adapter.parse({ type: 'data', data: '{ "names": ["a"] }' })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['a'])
    await expect(adapter.parse({ type: 'data', data: '!' })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_INVALID_DOCUMENT' } })
  })

  it('passes the upgraded document, options and throwOnError to validate', async () => {
    const validate = vi.fn(async () => {})
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      match: () => true,
      upgrade: () => ({ upgraded: true }),
      parse: () => ({}),
      setup: () => ({ strict: true }),
      validate,
    })()
    await adapter.validate(fileURLToPath(new URL('../../package.json', import.meta.url)), { throwOnError: true })

    expect(validate).toHaveBeenCalledExactlyOnceWith({
      document: expect.objectContaining({ value: { upgraded: true } }),
      options: { strict: true },
      throwOnError: true,
    })
  })

  it('awaits the work passed to waitUntil in settle, and the work that adds', async () => {
    const work = Promise.withResolvers<void>()
    const done = vi.fn()
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      match: () => true,
      parse({ waitUntil }) {
        waitUntil(new Promise(setImmediate).then(() => waitUntil(work.promise)))
        return {}
      },
    })()
    await adapter.parse({ type: 'data', data: {} })
    const settled = adapter.settle?.().then(done)
    await new Promise(setImmediate)

    expect(done).not.toHaveBeenCalled()
    work.resolve()
    await settled
    expect(done).toHaveBeenCalledOnce()
  })

  it('rejects settle when work fails, after the other work is done', async () => {
    const done = vi.fn()
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      match: () => true,
      parse({ waitUntil }) {
        waitUntil(Promise.reject(new Error('worker failed')))
        waitUntil(new Promise(setImmediate).then(done))
        return {}
      },
    })()
    await adapter.parse({ type: 'data', data: {} })

    await expect(adapter.settle?.()).rejects.toThrow('worker failed')
    expect(done).toHaveBeenCalledOnce()
  })

  it('rejects a parse that is canceled while it runs, and parses again after', async () => {
    const controller = new AbortController()
    const source = { type: 'data' as const, data: {} }
    const adapter = defineExtension({ kind: 'adapter', meta, match: () => true, parse: () => (controller.abort(), {}) })()

    await expect(adapter.parse(source, { signal: controller.signal })).rejects.toThrow('aborted')
    await expect(adapter.parse(source)).resolves.toHaveProperty('node')
  })
})
