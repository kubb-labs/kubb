import type { ExtensionManifest } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { canProvide, providesByDefault } from './capabilities.ts'

const manifest = (extra: Partial<ExtensionManifest> = {}): ExtensionManifest => ({
  kind: 'plugin',
  name: 'plugin-zod',
  export: 'pluginZod',
  displayName: 'Zod',
  description: '',
  ...extra,
})
const inferred = (value: boolean) => ({ key: 'inferred', path: ['inferred'], label: 'Inferred', type: 'boolean' as const, default: value })
const whenInferred = [{ name: 'types', when: { inferred: true } }]

describe('canProvide', () => {
  it('counts a capability listed under any option values', () => {
    expect(canProvide({ manifest: manifest({ options: [inferred(false)], provides: whenInferred }), name: 'types' })).toBe(true)
    expect(canProvide({ manifest: manifest({ provides: [{ name: 'schemas' }] }), name: 'types' })).toBe(false)
    expect(canProvide({ manifest: manifest(), name: 'types' })).toBe(false)
  })
})

describe('providesByDefault', () => {
  it('counts a capability without a condition', () => {
    expect(providesByDefault({ manifest: manifest({ provides: [{ name: 'types' }] }), name: 'types' })).toBe(true)
  })

  it('counts a conditional capability only when the option defaults match', () => {
    expect(providesByDefault({ manifest: manifest({ options: [inferred(false)], provides: whenInferred }), name: 'types' })).toBe(false)
    expect(providesByDefault({ manifest: manifest({ options: [inferred(true)], provides: whenInferred }), name: 'types' })).toBe(true)
  })

  it('counts a capability when any entry with its name holds', () => {
    expect(providesByDefault({ manifest: manifest({ options: [inferred(false)], provides: [...whenInferred, { name: 'types' }] }), name: 'types' })).toBe(true)
  })
})
