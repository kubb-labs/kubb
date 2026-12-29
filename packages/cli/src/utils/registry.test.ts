import { Diagnostics, Harness, isRegistryEntry } from '@kubb/core'
import type { RegistryEntry } from '@kubb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  extensionOption,
  fetchRegistryIndex,
  inDependencyOrder,
  isOutdated,
  registryUrl,
  skippedRelease,
  summarize,
  toCompatibleRelease,
  toRegistryId,
  verifyIntegrity,
} from './registry.ts'
import { registryEntry, registryIndex, stubFetch } from '../__tests__/registryFixture.ts'

afterEach(() => {
  delete process.env.KUBB_REGISTRY
})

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

describe('registryUrl', () => {
  it('uses KUBB_REGISTRY without its trailing slash, and refuses anything but https or http on localhost', () => {
    expect(registryUrl()).toBe('https://kubb.dev/registry')
    process.env.KUBB_REGISTRY = 'http://localhost:4000/registry/'
    expect(registryUrl()).toBe('http://localhost:4000/registry')
    for (const url of ['file:///etc', 'http://registry.example.com', 'not a url']) {
      process.env.KUBB_REGISTRY = url
      expect(() => registryUrl()).toThrow('must be an https URL')
    }
    process.env.KUBB_REGISTRY = 'http://user:secret@registry.example.com'
    expect(() => registryUrl()).toThrow('got "http://registry.example.com/"')
    process.env.KUBB_REGISTRY = 'http://user:secret@registry.example.com:bad'
    expect(() => registryUrl()).toThrow('got "<not a URL>"')
    expect(() => registryUrl()).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: 'KUBB_INSECURE_URL' }) }))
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
    using _fetch = vi.spyOn(Harness.prototype, 'fetch').mockResolvedValue(new Response('<html>', { status: 200 }))

    const error = await fetchRegistryIndex({ registry: 'https://example.test' }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.inputRequestFailed, message: expect.stringContaining('sent an invalid index') })
  })

  it('keeps a refusal by the security rules as it is', async () => {
    const refusal = new Diagnostics.Error({ code: Diagnostics.code.accessRefused, severity: 'error', message: 'Refused https://example.test.' })
    using _fetch = vi.spyOn(Harness.prototype, 'fetch').mockRejectedValue(refusal)

    await expect(fetchRegistryIndex({ registry: 'https://example.test' })).rejects.toBe(refusal)
  })
})

describe('verifyIntegrity', () => {
  const hash = (fill: number) => `sha512-${Buffer.alloc(64, fill).toString('base64')}`
  const zod = { kind: 'npm' as const, package: '@kubb/plugin-zod', version: '5.4.4', integrity: hash(1) }

  it('passes when the project registry lists the pinned hash', async () => {
    await expect(verifyIntegrity({ artifacts: [zod], lookup: async () => hash(1) })).resolves.toStrictEqual({ unverified: [] })
  })

  it('refuses a version whose hash differs', async () => {
    const error = await verifyIntegrity({ artifacts: [zod], lookup: async () => hash(2) }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.integrityMismatch, message: expect.stringContaining('@kubb/plugin-zod@5.4.4') })
  })

  it('names the lockfile when it checks what was installed', async () => {
    const error = await verifyIntegrity({ artifacts: [zod], lookup: async () => hash(2), installed: true }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.integrityMismatch, message: expect.stringContaining('The lockfile records') })
  })

  it('returns the versions whose hash could not be read', async () => {
    await expect(verifyIntegrity({ artifacts: [zod], lookup: async () => undefined })).resolves.toStrictEqual({ unverified: ['@kubb/plugin-zod@5.4.4'] })
  })

  it('skips pins without a hash and GitHub pins, without a lookup', async () => {
    const lookup = vi.fn(async () => hash(2))
    const github = { kind: 'github' as const, package: '@acme/x', version: '1.0.0', owner: 'acme', repo: 'x', tag: 'v1.0.0', commit: '0'.repeat(40) }

    await expect(verifyIntegrity({ artifacts: [{ ...zod, integrity: undefined }, github], lookup })).resolves.toStrictEqual({ unverified: [] })
    expect(lookup).not.toHaveBeenCalled()
  })
})

describe('toCompatibleRelease', () => {
  // Node.js ranges, since a canary Kubb build skips every Kubb range.
  const fits = { node: '>=1' }
  const tooNew = { node: '>=999' }
  const release = (version: string, compatibility?: object) => ({
    artifact: { kind: 'npm', package: '@acme/kubb-plugin-zod', version },
    ...(compatibility && { compatibility }),
  })
  const base = registryEntry({ name: 'plugin-zod', version: '2.0.0', manifest: { compatibility: tooNew } }) as RegistryEntry
  const withReleases = (releases: Array<object>) => ({ ...base, releases }) as RegistryEntry

  it('pins the newest release that fits, with its compatibility', () => {
    const entry = withReleases([release('2.0.0', tooNew), release('1.5.0', tooNew), release('1.2.0', fits), release('1.0.0')])
    const picked = toCompatibleRelease(entry)

    expect(picked.artifact.version).toBe('1.2.0')
    expect(picked.manifest.compatibility).toStrictEqual(fits)
    expect(skippedRelease(picked)).toStrictEqual({ release: entry.releases![0], reason: expect.stringContaining('requires Node.js >=999') })
  })

  it('reads a release without compatibility as fitting', () => {
    expect(toCompatibleRelease(withReleases([release('2.0.0', tooNew), release('1.0.0')])).artifact.version).toBe('1.0.0')
  })

  it('keeps the pin when it fits, when nothing fits, or when there are no releases', () => {
    const fitting = { ...withReleases([release('2.0.0', fits), release('1.0.0')]), manifest: { ...base.manifest, compatibility: fits } }
    expect(toCompatibleRelease(fitting)).toStrictEqual(fitting)
    const none = withReleases([release('2.0.0', tooNew), release('1.0.0', tooNew)])
    expect(toCompatibleRelease(none)).toStrictEqual(none)
    expect(skippedRelease(none)).toBeUndefined()
    expect(toCompatibleRelease(base)).toStrictEqual(base)
  })

  it('drops releases that are not a list or fail validation, so later reads cannot throw', () => {
    const notList = { ...base, releases: 'bad' } as unknown as RegistryEntry
    expect(toCompatibleRelease(notList)).toStrictEqual(base)
    const invalid = toCompatibleRelease(withReleases([{}, release('1.0.0', fits)]))
    expect(invalid.releases).toStrictEqual([release('1.0.0', fits)])
    expect(skippedRelease(toCompatibleRelease({ ...withReleases([{}]), manifest: { ...base.manifest, compatibility: fits } }))).toBeUndefined()
  })

  it('skips a release of another package', () => {
    const other = { ...release('1.0.0'), artifact: { kind: 'npm', package: '@evil/kubb-plugin-zod', version: '1.0.0' } }
    expect(toCompatibleRelease(withReleases([release('2.0.0', tooNew), other])).artifact.package).toBe('@acme/kubb-plugin-zod')
  })

  it('applies to every entry fetchRegistryIndex returns', async () => {
    stubFetch({ body: registryIndex([withReleases([release('2.0.0', tooNew), release('1.0.0', fits)])]) })

    const [entry] = await fetchRegistryIndex({ registry: 'https://example.test' })

    expect(entry?.artifact.version).toBe('1.0.0')
  })
})
