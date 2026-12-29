import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Diagnostics, isRegistryEntry } from '@kubb/core'
import { describe, expect, it, vi } from 'vitest'
import { extensionOption, fetchRegistryIndex, inDependencyOrder, isOutdated, summarize, toRegistryId } from './registry.ts'
import { registryEntry } from '../__tests__/registryFixture.ts'

describe('toRegistryId', () => {
  it('reads a bare slug as an official extension', () => {
    expect([toRegistryId('plugin-zod'), toRegistryId('acme/plugin-x')]).toStrictEqual(['kubb-labs/plugin-zod', 'acme/plugin-x'])
  })

  it.each(['@kubb/plugin-zod', 'acme/plugin-x/extra', '../x', 'Plugin-Zod', 'acme/'])('rejects %s', (input) => {
    expect(() => toRegistryId(input)).toThrow(
      expect.objectContaining({
        message: expect.stringContaining('is not a registry id'),
        diagnostic: expect.objectContaining({ code: 'KUBB_INVALID_ARGUMENT' }),
      }),
    )
  })
})

describe('extensionOption', () => {
  it('leaves out the separator when the text is empty', () => {
    expect(extensionOption({ id: 'acme/plugin-graphql', text: '' })).toStrictEqual({ value: 'acme/plugin-graphql', label: 'acme/plugin-graphql (community)' })
  })
})

describe('summarize', () => {
  it.each([
    ['the first sentence without its period', 'Zod schemas from your spec. Also writes mocks.', 'Zod schemas from your spec'],
    ['a longer sentence cut to 64 characters, ending with …', `${'a'.repeat(70)}.`, `${'a'.repeat(63)}…`],
    ['the text without terminal escape codes', '\u001B[31mZod\u001B[0m \u001B]8;;https://evil.test\u0007schemas\u001B]8;;\u0007. Also mocks.', 'Zod schemas'],
    ['other control characters as spaces', 'Zod\nschemas\tfrom your spec.', 'Zod schemas from your spec'],
  ])('keeps %s', (_label, description, expected) => {
    expect(summarize(description)).toBe(expected)
  })
})

describe('inDependencyOrder', () => {
  const entries = [
    registryEntry({ name: 'plugin-ts', version: '1.0.0' }),
    registryEntry({ name: 'plugin-zod', version: '1.0.0', manifest: { dependencies: ['plugin-ts'] } }),
    registryEntry({ name: 'plugin-faker', version: '1.0.0' }),
    registryEntry({ name: 'plugin-fetch', version: '1.0.0', manifest: { requires: ['types'] } }),
    registryEntry({ name: 'plugin-types', version: '1.0.0', manifest: { provides: [{ name: 'types' }] } }),
  ].filter(isRegistryEntry)

  it.each([
    {
      label: 'before the plugins that need it',
      dependentsFirst: false,
      ids: ['acme/plugin-zod', 'acme/plugin-faker', 'acme/plugin-ts'],
      expected: ['acme/plugin-ts', 'acme/plugin-zod', 'acme/plugin-faker'],
    },
    {
      label: 'after the plugins that need it with dependentsFirst',
      dependentsFirst: true,
      ids: ['acme/plugin-ts', 'acme/plugin-faker', 'acme/plugin-zod'],
      expected: ['acme/plugin-zod', 'acme/plugin-ts', 'acme/plugin-faker'],
    },
    {
      label: 'that provides a capability before the plugin that requires it',
      dependentsFirst: false,
      ids: ['acme/plugin-fetch', 'acme/plugin-types'],
      expected: ['acme/plugin-types', 'acme/plugin-fetch'],
    },
    {
      label: 'that provides a capability after the plugin that requires it with dependentsFirst',
      dependentsFirst: true,
      ids: ['acme/plugin-types', 'acme/plugin-fetch'],
      expected: ['acme/plugin-fetch', 'acme/plugin-types'],
    },
  ])('puts a plugin $label, and keeps the order of unrelated ids', ({ dependentsFirst, ids, expected }) => {
    expect(inDependencyOrder({ ids, entries, dependentsFirst })).toStrictEqual(expected)
  })
})

describe('isOutdated', () => {
  it('compares semver, treats an unknown installed version as outdated, and an invalid latest as not newer', () => {
    expect([
      isOutdated({ installed: '1.9.0', latest: '1.10.0' }),
      isOutdated({ installed: '1.10.0', latest: '1.10.0' }),
      isOutdated({ installed: undefined, latest: '1.0.0' }),
      isOutdated({ installed: '1.0.0', latest: 'latest' }),
    ]).toStrictEqual([true, false, true, false])
  })
})

describe('fetchRegistryIndex', () => {
  it('reports a 200 whose body is not JSON as an invalid index, not as unreachable', async () => {
    using _fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>', { status: 200 }))

    const error = await fetchRegistryIndex().catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.inputRequestFailed, message: expect.stringContaining('sent an invalid index') })
  })

  it('names the network failure behind a registry it cannot reach', async () => {
    const cause = new Error('getaddrinfo ENOTFOUND kubb.dev')
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause }))

    await expect(fetchRegistryIndex()).rejects.toMatchObject({
      message: 'Could not read https://kubb.dev/registry/index.json: getaddrinfo ENOTFOUND kubb.dev',
      diagnostic: { code: 'KUBB_INPUT_UNREACHABLE' },
    })
  })

  it('refuses a redirect without requesting its target', async () => {
    const requested: Array<string | undefined> = []
    await using server = createServer((request, response) => {
      requested.push(request.url)
      response.writeHead(302, { location: '/elsewhere.json' }).end()
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const { port } = server.address() as AddressInfo
    const { fetch } = globalThis
    using _fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => fetch(`http://127.0.0.1:${port}/index.json`, init))

    await expect(fetchRegistryIndex()).rejects.toMatchObject({
      message: 'Could not read https://kubb.dev/registry/index.json: unexpected redirect',
      diagnostic: { code: 'KUBB_INPUT_UNREACHABLE' },
    })
    expect(requested).toStrictEqual(['/index.json'])
  })
})
