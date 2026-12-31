import { describe, expect, it } from 'vitest'
import * as z from 'zod/mini'
import { isExtensionManifest, isPackageName, isRegistryEntry, manifestProblems } from './manifest.ts'
import type { ExtensionManifest } from './manifest.ts'
import { manifestSchema } from './manifest-schema.ts'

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
  it.each(['@kubb/plugin-ts', 'lodash.merge'])('accepts %s', (name) => {
    expect(isPackageName(name)).toBe(true)
  })

  it.each(['./plugin.ts', 'https://example.com/x.js', 'node:fs', '--registry=evil', '@kubb/plugin-ts/sub'])('rejects %s', (name) => {
    expect(isPackageName(name)).toBe(false)
  })
})

describe('isExtensionManifest', () => {
  it('accepts a manifest with the required fields', () => {
    expect(isExtensionManifest({ ...manifest, compatibility: { kubb: '>=5.8.0', node: '>=22' }, options: [] })).toBe(true)
  })

  it('accepts unknown keys in the manifest, an option and a choice, which a later Kubb can add', () => {
    const option = { ...select, hint: 'Pick one', choices: select.choices.map((choice) => ({ ...choice, icon: 'star' })) }

    expect(isExtensionManifest({ ...manifest, theme: 'dark', options: [option] })).toBe(true)
  })

  it('accepts the `provides` and `requires` fields of a v5 manifest, and ignores them', () => {
    expect(isExtensionManifest({ ...manifest, provides: [{ name: 'types', when: { inferred: true } }], requires: ['types'] })).toBe(true)
  })

  it('accepts a placeholder and a multi-line text option', () => {
    const option = { key: 'banner', path: ['output', 'banner'], label: 'Banner', type: 'text', placeholder: '/* eslint-disable */', multiline: true }

    expect(isExtensionManifest({ ...manifest, options: [option] })).toBe(true)
  })

  it('accepts runtime dependencies with semver ranges', () => {
    expect(
      isExtensionManifest({
        ...manifest,
        runtimeDependencies: { zod: '^4.0.0', '@tanstack/vue-query': '^5.41.0', vue: '>=3.3.0', axios: '^1.7.0 || ^2.0.0', valibot: '1.0.0-beta-' },
      }),
    ).toBe(true)
  })

  it.each([
    ['an unknown kind', { ...manifest, kind: 'theme' }],
    ['an export that is not an identifier', { ...manifest, export: 'x } from "y"' }],
    ['an unknown compatibility key', { ...manifest, compatibility: { kubbb: '>=5' } }],
    ['a dependency that is not an extension name', { ...manifest, dependencies: ['../plugin-ts'] }],
    ['runtime dependencies that are a list', { ...manifest, runtimeDependencies: ['zod'] }],
    ['a runtime dependency that is not a package name', { ...manifest, runtimeDependencies: { '--registry=evil': '^1.0.0' } }],
    ['a runtime dependency with an npm alias', { ...manifest, runtimeDependencies: { zod: 'npm:evil@1.0.0' } }],
    ['a runtime dependency with a URL', { ...manifest, runtimeDependencies: { zod: 'https://example.com/zod.tgz' } }],
    ['a runtime dependency with a line break', { ...manifest, runtimeDependencies: { zod: '^4.0.0\n|| ^5.0.0' } }],
    ['a runtime dependency with a range over 256 characters', { ...manifest, runtimeDependencies: { zod: `^4.0.0${' || ^4.0.0'.repeat(26)}` } }],
    ['a runtime dependency named __proto__', { ...manifest, runtimeDependencies: JSON.parse('{ "__proto__": "^1.0.0" }') }],
    ['an empty display name', { ...manifest, displayName: '' }],
    ['an icon that is not an HTTPS URL', { ...manifest, icon: { light: 'http://kubb.dev/icon.svg' } }],
    ['an option path that reaches a prototype', { ...manifest, options: [{ ...select, path: ['__proto__', 'polluted'] }] }],
    ['a choice without a value', { ...manifest, options: [{ ...select, choices: [{ label: 'Named' }] }] }],
    ['a placeholder that is not a string', { ...manifest, options: [{ ...select, placeholder: 1 }] }],
    ['a multiline that is not a boolean', { ...manifest, options: [{ ...select, multiline: 'yes' }] }],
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

  it('reads a default set to undefined as no default', () => {
    expect(problems([{ ...select, default: undefined }])).toStrictEqual([])
  })

  it('reports a runtime dependency range that is not a semver range', () => {
    expect(manifestProblems({ ...manifest, runtimeDependencies: { zod: '4next', vue: '^3.3.0' } } as ExtensionManifest)).toStrictEqual([
      'runtime dependency "zod" has "4next", which is not a semver range',
    ])
  })

  it('reports a compatibility range that is not a semver range', () => {
    expect(manifestProblems({ ...manifest, compatibility: { kubb: 'latest', node: '>=22' } } as ExtensionManifest)).toStrictEqual([
      'compatibility.kubb is "latest", which is not a semver range',
    ])
  })
})

describe('schemas/kubb-extension.json', () => {
  it('is generated from the manifest schema', async () => {
    // `any` writes an open schema for a JSON value, which zod checks with a function.
    const generated = z.toJSONSchema(manifestSchema, { target: 'draft-07', unrepresentable: 'any' })

    await expect(`${JSON.stringify(generated, null, 2)}\n`).toMatchFileSnapshot('../../schemas/kubb-extension.json')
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
    ['an unknown artifact kind', { ...entry, artifact: { ...entry.artifact, kind: 'git' } }],
    ['a GitHub owner that starts with a dash', { ...entry, artifact: { ...github, owner: '-acme' } }],
    ['a GitHub repo of ..', { ...entry, artifact: { ...github, repo: '..' } }],
    ['a short commit', { ...entry, artifact: { ...github, commit: '0123456' } }],
    ['a tag that names another version', { ...entry, artifact: { ...github, tag: 'v1.3.0' } }],
    ['a manifest of another kind', { ...entry, kind: 'adapter' }],
    ['an invalid manifest', { ...entry, manifest: { ...manifest, export: '' } }],
  ])('rejects %s', (_label, value) => {
    expect(isRegistryEntry(value)).toBe(false)
  })
})
