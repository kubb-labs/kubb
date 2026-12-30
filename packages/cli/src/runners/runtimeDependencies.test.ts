import type { ExtensionManifest } from '@kubb/core'
import { describe, expect, it, vi } from 'vitest'
import * as log from '@internals/shared/cli'
import { missingRuntimeDependencies } from './runtimeDependencies.ts'

vi.mock('@internals/shared/cli', () => ({ logWarn: vi.fn() }))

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

  it.each([
    { first: '^4.0.0', second: '^4.2.0', installed: '^4.2.0' },
    { first: '^4.2.0', second: '^4.0.0', installed: '^4.2.0' },
    { first: '>=4.1.5', second: '~4.1.0', installed: '>=4.1.5 ~4.1.0' },
    { first: '4.0.0 - 4.5.0', second: '>=4.2.0', installed: '>=4.0.0 <=4.5.0 >=4.2.0' },
  ])('picks zod@$installed when the plugins list $first and $second', ({ first, second, installed }) => {
    const targets = [target('plugin-a', { zod: first }), target('plugin-b', { zod: second })]

    expect(missingRuntimeDependencies({ targets, versions: new Map() })).toStrictEqual(new Map([['zod', installed]]))
  })

  it('picks the range of the last plugin and warns when two ranges do not overlap', () => {
    const targets = [target('plugin-ts', { zod: '^3.0.0' }), target('plugin-zod', { zod: '^4.0.0' })]

    expect(missingRuntimeDependencies({ targets, versions: new Map() })).toStrictEqual(new Map([['zod', '^4.0.0']]))
    expect(log.logWarn).toHaveBeenCalledWith('zod@^3.0.0 and zod@^4.0.0 do not overlap. Installing zod@^4.0.0 for plugin-zod.')
  })
})
