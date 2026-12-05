import type { ExtensionManifest } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { missingRuntimeDependencies } from './runtimeDependencies.ts'

function target(name: string, runtimeDependencies: Record<string, string>): { manifest: ExtensionManifest } {
  return { manifest: { kind: 'plugin', name, export: name, displayName: name, description: 'A plugin.', runtimeDependencies } }
}

describe('missingRuntimeDependencies', () => {
  it('joins each overlapping || part when two ranges partly overlap', () => {
    const targets = [target('plugin-a', { zod: '^3.0.0 || ^4.0.0' }), target('plugin-b', { zod: '>=3.5.0' })]

    expect(missingRuntimeDependencies({ targets, versions: new Map() })).toStrictEqual(new Map([['zod', '^3.0.0 >=3.5.0 || ^4.0.0 >=3.5.0']]))
  })

  it('leaves out the || parts that do not overlap', () => {
    const targets = [target('plugin-a', { zod: '^3.0.0 || ^4.0.0' }), target('plugin-b', { zod: '>=4.1.0 <5.0.0 || ^2.0.0' })]

    expect(missingRuntimeDependencies({ targets, versions: new Map() })).toStrictEqual(new Map([['zod', '^4.0.0 >=4.1.0 <5.0.0']]))
  })

  it('leaves out a package the same command installs, so it keeps its pinned version', () => {
    const targets = [target('plugin-a', { '@kubb/plugin-ts': '^4.0.0', zod: '^4.0.0' })]

    expect(missingRuntimeDependencies({ targets, versions: new Map(), installing: ['@kubb/plugin-ts'] })).toStrictEqual(new Map([['zod', '^4.0.0']]))
  })
})
