import { fileURLToPath } from 'node:url'
import { ast, defineExtension, macroRootEnums } from '@kubb/kit'
import type { AdapterFactoryOptions } from '@kubb/kit'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'

type Options = { prefix?: string }
type Channel = { address: string }
type Spec = { asyncapi: string; channels: Record<string, Channel> }
type AdapterEvents = AdapterFactoryOptions<'events', Options, Required<Options>, Spec>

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

  it.each([
    ['match returns false', { openapi: '3.1.0' }],
    ['the input is not an object', 'just text\non two lines'],
  ])('stops with KUBB_INVALID_DOCUMENT when %s', async (_title, data) => {
    await expect(adapterEvents().parse({ type: 'data', data })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_INVALID_DOCUMENT' } })
  })

  it('exposes the macros option of the user', () => {
    expect(adapterEvents({ macros: [macroRootEnums] }).macros).toStrictEqual([macroRootEnums])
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
      match: (value) => 'names' in value,
      upgrade: async ({ names }) => ({ list: names }),
      parse: ({ document }) => ({
        schemas: document.resolve<Array<string>>('#/list')!.value.map((name) => ast.factory.createSchema({ type: 'string', name })),
      }),
    })()
    const { node } = await adapter.parse({ type: 'data', data: '{ "names": ["a"] }' })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['a'])
    await expect(adapter.parse({ type: 'data', data: '!' })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_INVALID_DOCUMENT' } })
  })

  it('passes the upgraded document and throwOnError to validate', async () => {
    const validate = vi.fn(async () => {})
    const adapter = defineExtension({ kind: 'adapter', meta, match: () => true, upgrade: () => ({ upgraded: true }), parse: () => ({}), validate })()
    await adapter.validate(fileURLToPath(new URL('../../package.json', import.meta.url)), { throwOnError: true })

    expect(validate).toHaveBeenCalledExactlyOnceWith({ document: expect.objectContaining({ value: { upgraded: true } }), throwOnError: true })
  })

  it('awaits the work passed to waitUntil in settle', async () => {
    const work = Promise.withResolvers<void>()
    const done = vi.fn()
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      match: () => true,
      parse({ waitUntil }) {
        waitUntil(work.promise)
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

  it('rejects build next to parse', () => {
    // @ts-expect-error An adapter has either `build` or `match` and `parse`.
    defineExtension({ kind: 'adapter', meta, match: () => true, parse: () => ({}), build: () => ({ parse: vi.fn() }) })
  })
})
