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

  it('awaits the work passed to waitUntil in settle', async () => {
    const done = vi.fn()
    const adapter = defineExtension({
      kind: 'adapter',
      meta,
      match: () => true,
      parse({ waitUntil }) {
        waitUntil(Promise.resolve().then(done))
        return {}
      },
    })()
    await adapter.parse({ type: 'data', data: {} })
    await adapter.settle?.()

    expect(done).toHaveBeenCalledOnce()
  })

  it('rejects build next to parse', () => {
    // @ts-expect-error An adapter has either `build` or `match` and `parse`.
    defineExtension({ kind: 'adapter', meta, match: () => true, parse: () => ({}), build: () => ({ parse: vi.fn() }) })
  })
})
