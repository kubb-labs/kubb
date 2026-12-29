import { describe, expect, it } from 'vitest'
import * as z from 'zod/mini'
import schema from '../schemas/kubb-extension.json'
import { isExtensionManifest, isPackageName, isRegistryEntry, isRegistryRelease, manifestProblems } from './manifest.ts'
import type { ExtensionManifest } from './manifest.ts'
import { manifestSchema } from './manifestSchema.ts'

const manifest = { kind: 'plugin', name: 'plugin-zod', export: 'pluginZod', displayName: 'Zod', description: 'Generates Zod schemas.' }
const select = {
  key: 'mode',
  path: ['output', 'mode'],
  label: 'Mode',
  type: 'select',
  default: { type: 'named', casing: null },
  choices: [{ value: null }, { value: { casing: null, type: 'named' } }],
}

describe('isPackageName', () => {
  it.each(['@kubb/plugin-ts', 'kubb', '@acme/kubb-plugin-x', 'lodash.merge'])('accepts %s', (name) => {
    expect(isPackageName(name)).toBe(true)
  })

  it.each(['./plugin.ts', '/abs/plugin', 'https://example.com/x.js', 'node:fs', '--registry=evil', 'Upper', '@kubb/plugin-ts/sub', ''])(
    'rejects %s',
    (name) => {
      expect(isPackageName(name)).toBe(false)
    },
  )
})

describe('isExtensionManifest', () => {
  it('accepts a manifest with the required fields', () => {
    expect(isExtensionManifest({ ...manifest, compatibility: { kubb: '>=5.8.0', node: '>=22' }, options: [] })).toBe(true)
  })

  it('accepts unknown keys in the manifest, an option and a choice, which a later Kubb can add', () => {
    const option = { ...select, hint: 'Pick one', choices: select.choices.map((choice) => ({ ...choice, icon: 'star' })) }

    expect(isExtensionManifest({ ...manifest, theme: 'dark', options: [option] })).toBe(true)
  })

  it('accepts maintainers and dependencies', () => {
    expect(
      isExtensionManifest({
        ...manifest,
        maintainers: [{ name: 'Stijn Van Hulle', github: 'stijnvanhulle' }, { name: 'Acme' }],
        dependencies: ['plugin-ts'],
        optionalDependencies: ['plugin-zod'],
      }),
    ).toBe(true)
  })

  it('accepts capabilities an extension provides and requires', () => {
    const inferred = { key: 'inferred', path: ['inferred'], label: 'Inferred', type: 'boolean' }
    expect(
      isExtensionManifest({
        ...manifest,
        options: [inferred],
        provides: [{ name: 'types', when: { inferred: true } }, { name: 'schemas' }],
        requires: ['types'],
      }),
    ).toBe(true)
  })

  it('accepts runtime dependencies with semver ranges', () => {
    expect(
      isExtensionManifest({ ...manifest, runtimeDependencies: { zod: '^4.0.0', '@tanstack/vue-query': '^5.41.0', vue: '>=3.3.0', axios: '^1.7.0 || ^2.0.0' } }),
    ).toBe(true)
  })

  it('accepts a prerelease range that ends in a hyphen', () => {
    expect(isExtensionManifest({ ...manifest, runtimeDependencies: { zod: '4.0.0-beta-' } })).toBe(true)
  })

  it('accepts a beta flag', () => {
    expect(isExtensionManifest({ ...manifest, beta: true })).toBe(true)
  })

  it.each([
    ['an unknown kind', { ...manifest, kind: 'theme' }],
    ['a missing export', { ...manifest, export: undefined }],
    ['an export that is not an identifier', { ...manifest, export: 'x } from "y"' }],
    ['an unknown compatibility key', { ...manifest, compatibility: { kubbb: '>=5' } }],
    ['a maintainer without a name', { ...manifest, maintainers: [{ github: 'stijnvanhulle' }] }],
    ['a maintainer with an empty GitHub name', { ...manifest, maintainers: [{ name: 'Acme', github: '' }] }],
    ['a maintainer with an unknown property', { ...manifest, maintainers: [{ name: 'Acme', githubUrl: 'https://github.com/acme' }] }],
    ['a dependency that is not an extension name', { ...manifest, dependencies: ['../plugin-ts'] }],
    ['an optional dependency that is not an extension name', { ...manifest, optionalDependencies: ['../plugin-faker'] }],
    ['a capability without a name', { ...manifest, provides: [{ when: { inferred: true } }] }],
    ['a capability that is a string', { ...manifest, provides: ['types'] }],
    ['a capability with an unknown property', { ...manifest, provides: [{ name: 'types', if: {} }] }],
    ['a capability with an empty condition', { ...manifest, provides: [{ name: 'types', when: {} }] }],
    ['a capability that depends on an option the manifest lacks', { ...manifest, provides: [{ name: 'types', when: { inferred: true } }] }],
    ['a required capability that is not a name', { ...manifest, requires: ['Operation Types'] }],
    ['runtime dependencies that are a list', { ...manifest, runtimeDependencies: ['zod'] }],
    ['a runtime dependency that is not a package name', { ...manifest, runtimeDependencies: { '--registry=evil': '^1.0.0' } }],
    ['a runtime dependency without a range', { ...manifest, runtimeDependencies: { zod: '' } }],
    ['a runtime dependency with a tag', { ...manifest, runtimeDependencies: { zod: 'latest' } }],
    ['a runtime dependency with a file spec', { ...manifest, runtimeDependencies: { zod: 'file:../zod' } }],
    ['a runtime dependency with an npm alias', { ...manifest, runtimeDependencies: { zod: 'npm:evil@1.0.0' } }],
    ['a runtime dependency with a URL', { ...manifest, runtimeDependencies: { zod: 'https://example.com/zod.tgz' } }],
    ['a runtime dependency with a leading space', { ...manifest, runtimeDependencies: { zod: ' ^4.0.0' } }],
    ['a runtime dependency with a trailing space', { ...manifest, runtimeDependencies: { zod: '^4.0.0 ' } }],
    ['a runtime dependency with a line break', { ...manifest, runtimeDependencies: { zod: '^4.0.0\n|| ^5.0.0' } }],
    ['a runtime dependency with a tab', { ...manifest, runtimeDependencies: { zod: '^4.0.0\t|| ^5.0.0' } }],
    ['a runtime dependency with a tag that starts with a digit', { ...manifest, runtimeDependencies: { zod: '4next' } }],
    ['a runtime dependency with a workspace spec', { ...manifest, runtimeDependencies: { zod: 'workspace:^' } }],
    ['a runtime dependency with a GitHub spec', { ...manifest, runtimeDependencies: { zod: 'github:colinhacks/zod' } }],
    ['a runtime dependency whose range is not a string', { ...manifest, runtimeDependencies: { zod: 4 } }],
    ['a runtime dependency with a range over 256 characters', { ...manifest, runtimeDependencies: { zod: `^4.0.0${' || ^4.0.0'.repeat(26)}` } }],
    ['a runtime dependency named __proto__', { ...manifest, runtimeDependencies: JSON.parse('{ "__proto__": "^1.0.0" }') }],
    ['an unknown role', { ...manifest, role: 'consmer' }],
    ['a beta flag that is not a boolean', { ...manifest, beta: 'yes' }],
    ['an empty display name', { ...manifest, displayName: '' }],
    ['an icon that is not an object', { ...manifest, icon: 5 }],
    ['an icon that is not an HTTPS URL', { ...manifest, icon: { light: 'http://kubb.dev/icon.svg' } }],
    ['tags that are not a list', { ...manifest, tags: {} }],
    ['options that are not a list', { ...manifest, options: {} }],
    ['an option without a label', { ...manifest, options: [{ ...select, label: '' }] }],
    ['an option of an unknown type', { ...manifest, options: [{ ...select, type: 'color' }] }],
    ['an option path that reaches a prototype', { ...manifest, options: [{ ...select, path: ['__proto__', 'polluted'] }] }],
    ['a choice without a value', { ...manifest, options: [{ ...select, choices: [{ label: 'Named' }] }] }],
    ['an option that fails manifestProblems', { ...manifest, options: [select, select] }],
  ])('rejects %s', (_label, value) => {
    expect(isExtensionManifest(value)).toBe(false)
  })

  it('accepts a select whose object default equals a choice in another key order', () => {
    expect(isExtensionManifest({ ...manifest, options: [select] })).toBe(true)
  })
})

describe('manifestProblems', () => {
  const problems = (options: Array<unknown>) => manifestProblems({ ...manifest, options } as ExtensionManifest)

  it('reports duplicate keys, a select without choices, and a default that is no choice', () => {
    expect(problems([select, { ...select, choices: [] }, { ...select, key: 'other', default: 'auto' }])).toStrictEqual([
      'option "mode" is declared more than once',
      'option "mode" is a select without choices',
      'option "other" has a default that is not one of its choices',
    ])
  })

  it('passes options without problems', () => {
    expect(problems([select, { key: 'path', path: ['output', 'path'], label: 'Path', type: 'text' }])).toStrictEqual([])
  })

  it('reports a runtime dependency range that is not a semver range', () => {
    expect(manifestProblems({ ...manifest, runtimeDependencies: { zod: '4next', vue: '^3.3.0' } } as ExtensionManifest)).toStrictEqual([
      'runtime dependency "zod" has "4next", which is not a semver range',
    ])
  })
})

describe('manifestProblems for capabilities', () => {
  it('reports a condition on an option the manifest does not declare', () => {
    expect(manifestProblems({ ...manifest, provides: [{ name: 'types', when: { inferred: true } }] } as ExtensionManifest)).toStrictEqual([
      'capability "types" depends on "inferred", which is not an option',
    ])
  })
})

describe('schemas/kubb-extension.json', () => {
  it('is generated from the manifest schema', async () => {
    // `any` writes an open schema for a JSON value, which zod checks with a function.
    const generated = z.toJSONSchema(manifestSchema, { target: 'draft-07', unrepresentable: 'any' })

    await expect(`${JSON.stringify(generated, null, 2)}\n`).toMatchFileSnapshot('../schemas/kubb-extension.json')
  })
})

describe('the runtimeDependencies pattern in the JSON Schema', () => {
  const pattern = new RegExp(schema.properties.runtimeDependencies.additionalProperties.pattern)

  it.each(['^4.0.0', '*', '1.x', '>=1.0.0 <2.0.0', '^4.0.0 || ^5.0.0', '^4.0.0-beta.1', '4.0.0-beta-'])('accepts %j', (range) => {
    expect(pattern.test(range)).toBe(true)
  })

  it.each([
    ' ^4.0.0',
    '^4.0.0 ',
    '^4.0.0\n|| ^5.0.0',
    '^4.0.0\t|| ^5.0.0',
    '^4.0.0 ||',
    'latest',
    'file:../zod',
    'npm:evil@1.0.0',
    'https://example.com/zod.tgz',
  ])('rejects %j, as the CLI does', (range) => {
    expect(pattern.test(range)).toBe(false)
  })
})

describe('isRegistryEntry', () => {
  const entry = {
    id: 'kubb-labs/plugin-zod',
    kind: 'plugin',
    type: 'official',
    artifact: { kind: 'npm', package: '@kubb/plugin-zod', version: '5.4.4' },
    manifest,
    submittedAt: '2026-10-12T20:00:00Z',
    publishedAt: '2026-10-12T20:00:00Z',
    reviewedAt: '2026-10-12T20:00:00Z',
  }

  const github = {
    kind: 'github',
    package: '@acme/kubb-plugin-x',
    version: '1.2.0',
    owner: 'Acme',
    repo: 'kubb-plugin-x',
    tag: 'v1.2.0',
    commit: '0123456789abcdef0123456789abcdef01234567',
  }

  it('accepts a pinned entry with a valid manifest of its kind', () => {
    expect(isRegistryEntry(entry)).toBe(true)
    expect(isRegistryEntry({ ...entry, artifact: { ...entry.artifact, integrity: `sha512-${Buffer.alloc(64).toString('base64')}` } })).toBe(true)
  })

  it.each([
    ['a tag with a leading v', github],
    ['a tag equal to the version', { ...github, tag: '1.2.0' }],
  ])('accepts a GitHub artifact with %s', (_label, artifact) => {
    expect(isRegistryEntry({ ...entry, artifact })).toBe(true)
  })

  it.each([
    ['a bare slug as id', { ...entry, id: 'plugin-zod' }],
    ['an unknown type', { ...entry, type: 'verified' }],
    ['a package name that is a flag', { ...entry, artifact: { ...entry.artifact, package: '--registry=https://evil.test' } }],
    ['a version that is not semver', { ...entry, artifact: { ...entry.artifact, version: 'latest' } }],
    ['an integrity that is not SHA-512', { ...entry, artifact: { ...entry.artifact, integrity: 'sha1-ZXZpbA==' } }],
    ['an unknown artifact kind', { ...entry, artifact: { ...entry.artifact, kind: 'git' } }],
    ['a GitHub owner that starts with a dash', { ...entry, artifact: { ...github, owner: '-acme' } }],
    ['a GitHub repo of ..', { ...entry, artifact: { ...github, repo: '..' } }],
    ['a short commit', { ...entry, artifact: { ...github, commit: '0123456' } }],
    ['an upper-case commit', { ...entry, artifact: { ...github, commit: github.commit.toUpperCase() } }],
    ['a tag that names another version', { ...entry, artifact: { ...github, tag: 'v1.3.0' } }],
    ['a manifest of another kind', { ...entry, kind: 'adapter' }],
    ['an invalid manifest', { ...entry, manifest: { ...manifest, export: '' } }],
  ])('rejects %s', (_label, value) => {
    expect(isRegistryEntry(value)).toBe(false)
  })
})

describe('isRegistryRelease', () => {
  const entry = { artifact: { kind: 'npm' as const, package: '@kubb/plugin-zod', version: '5.5.0' } }
  const release = {
    artifact: { kind: 'npm', package: '@kubb/plugin-zod', version: '5.3.0' },
    compatibility: { kubb: '>=5.0.0' },
  }
  const github = {
    kind: 'github' as const,
    package: '@acme/kubb-plugin-x',
    version: '1.2.0',
    owner: 'acme',
    repo: 'kubb-plugin-x',
    tag: 'v1.2.0',
    commit: '0123456789abcdef0123456789abcdef01234567',
  }

  it('accepts an older pin of the same package', () => {
    expect(isRegistryRelease({ release, entry })).toBe(true)
    expect(isRegistryRelease({ release: { ...release, compatibility: undefined }, entry })).toBe(true)
  })

  it('accepts a GitHub release of the same repository', () => {
    expect(isRegistryRelease({ release: { ...release, artifact: { ...github, version: '1.1.0', tag: 'v1.1.0' } }, entry: { artifact: github } })).toBe(true)
  })

  it.each([
    ['another package', { ...release, artifact: { ...release.artifact, package: '@evil/plugin-zod' } }],
    ['a version that is not semver', { ...release, artifact: { ...release.artifact, version: 'latest' } }],
    ['a range that is not a string', { ...release, compatibility: { kubb: 5 } }],
    ['an unknown compatibility key', { ...release, compatibility: { kubbb: '>=99' } }],
    ['a missing artifact', { compatibility: release.compatibility }],
  ])('rejects %s', (_label, value) => {
    expect(isRegistryRelease({ release: value, entry })).toBe(false)
  })

  it('rejects a GitHub release of another repository', () => {
    expect(isRegistryRelease({ release: { ...release, artifact: { ...github, repo: 'fork' } }, entry: { artifact: github } })).toBe(false)
  })
})
