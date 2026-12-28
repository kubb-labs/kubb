import { fileURLToPath } from 'node:url'
import { ast, createDiscriminatorRule, defineExtension, macroRootEnums } from '@kubb/kit'
import type { AdapterType, SchemaObject } from '@kubb/kit'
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

  it('adds the schemas of `schemas.add` to the ones parse returns', async () => {
    const adapterMessages = defineExtension({
      kind: 'adapter',
      meta,
      match: (value) => 'asyncapi' in value,
      jsonSchema: () => ({ definitions: ['#/components/schemas'] }),
      parse({ document, schemas }) {
        for (const { key, value, pointer } of document.entries<SchemaObject>('#/components/messages')) schemas.add({ name: key, schema: value, pointer })
        return { schemas: [ast.factory.createSchema({ type: 'string', name: 'Own' })] }
      },
    })
    const components = {
      messages: { Ping: { type: 'object', properties: { at: { $ref: '#/components/schemas/Time' } } } },
      schemas: { Time: { type: 'string' } },
    }
    const { node } = await adapterMessages().parse({ type: 'data', data: { asyncapi: '3.0.0', components } })

    expect(node.schemas.map(({ name }) => name)).toStrictEqual(['Own', 'Time', 'Ping'])
  })

  it('reads JSON Schemas with the `rules` of the adapter, and keeps the schema of parse over an added one with its name', async () => {
    const adapterPets = defineExtension({
      kind: 'adapter',
      meta,
      match: (value) => 'asyncapi' in value,
      rules: () => [createDiscriminatorRule({ keyword: 'discriminator', read: (value) => (typeof value === 'string' ? { propertyName: value } : undefined) })],
      parse({ document, schemas }) {
        for (const { key, value } of document.entries<SchemaObject>('#/components/schemas')) schemas.add({ name: key, schema: value })
        return { schemas: [ast.factory.createSchema({ type: 'string', name: 'Cat' })] }
      },
    })
    const schemas = { Pet: { discriminator: 'kind', oneOf: [{ $ref: '#/components/schemas/Cat' }] }, Cat: { type: 'object' } }
    const { node } = await adapterPets().parse({ type: 'data', data: { asyncapi: '3.0.0', components: { schemas } } })

    expect(node.schemas).toMatchObject([
      { name: 'Cat', type: 'string' },
      { name: 'Pet', discriminatorPropertyName: 'kind' },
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
