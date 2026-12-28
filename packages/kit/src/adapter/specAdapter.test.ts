import { fileURLToPath } from 'node:url'
import { ast, defineExtension, macroDedupeUnion } from '@kubb/kit'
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
  setup: ({ prefix = '' }) => ({ options: { prefix } }),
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

  it('keeps the options of the user, and exposes their macros', () => {
    const options = { macros: [macroDedupeUnion] }

    expect(adapterEvents(options)).toMatchObject({ name: 'events', meta, options, macros: [macroDedupeUnion] })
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
      setup: () => ({ options: { strict: true } }),
      validate,
    })()
    await adapter.validate(fileURLToPath(new URL('../../package.json', import.meta.url)), { throwOnError: true })

    expect(validate).toHaveBeenCalledExactlyOnceWith({
      document: expect.objectContaining({ value: { upgraded: true } }),
      options: { strict: true },
      throwOnError: true,
    })
  })

  it('passes the user options to parse when setup returns nothing', async () => {
    const setup = vi.fn()
    const adapter = defineExtension<AdapterType<'events', Options, Options, Spec>>({
      kind: 'adapter',
      meta,
      match: () => true,
      setup,
      parse: ({ options }) => ({ schemas: [ast.factory.createSchema({ type: 'string', name: `${options.prefix}orders` })] }),
    })({ prefix: 'on-' })
    const { node } = await adapter.parse({ type: 'data', data: JSON.stringify(spec) })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['on-orders'])
    expect(setup).toHaveBeenCalledExactlyOnceWith({ prefix: 'on-' })
  })

  it.each(['adapter', 'parser'] as const)('fails when setup of the %s returns the options themselves', (kind) => {
    const create = defineExtension({ kind, meta, match: () => true, setup: () => ({ prefix: 'on-' }), parse: () => ({}), print: () => '' } as never)

    expect(() => create({})).toThrow(`\`setup\` of the ${kind} "events" returned something other than \`{ options }\`.`)
  })

  it('merges the options setup of a parser returns onto the user options', () => {
    const parserText = defineExtension<Options & { indent?: number }, object, unknown, Required<Options>>({
      kind: 'parser',
      meta: { name: 'text' },
      setup: ({ prefix = 'on-' }) => ({ options: { prefix } }),
      match: () => true,
      parse: (_file, { options }) => JSON.stringify(options),
      print: () => '',
    })

    expect(parserText({ indent: 2 }).parse({} as never)).toBe('{"indent":2,"prefix":"on-"}')
  })

  it('rejects a parse that is canceled while it runs, and parses again after', async () => {
    const controller = new AbortController()
    const source = { type: 'data' as const, data: {} }
    const adapter = defineExtension({ kind: 'adapter', meta, match: () => true, parse: () => (controller.abort(), {}) })()

    await expect(adapter.parse(source, { signal: controller.signal })).rejects.toThrow('aborted')
    await expect(adapter.parse(source)).resolves.toHaveProperty('node')
  })

  it('still takes a definition with build', async () => {
    const node = ast.factory.createInput()
    const adapter = defineExtension({ kind: 'adapter', meta, build: () => ({ parse: () => ({ node, document: null }), validate: async () => {} }) })()

    await expect(adapter.parse({ type: 'data', data: '' })).resolves.toStrictEqual({ node, document: null })
  })
})
