import { describe, expect, it } from 'vitest'
import { missingPluginDependencies } from './plugin-selection.ts'

describe('missingPluginDependencies', () => {
  const manifest = (name: string, extra: object = {}) => ({ kind: 'plugin' as const, name, export: 'plugin', displayName: name, description: '', ...extra })
  const ts = manifest('plugin-ts')
  const axios = manifest('plugin-axios', { dependencies: ['plugin-ts'], role: 'client' })
  const reactQuery = manifest('plugin-react-query', { dependencies: ['plugin-ts'], role: 'consumer' })
  const msw = manifest('plugin-msw', { dependencies: ['plugin-ts'], optionalDependencies: ['plugin-faker'] })

  it('passes a complete selection', () => {
    expect(missingPluginDependencies([ts, axios, reactQuery, msw])).toEqual([])
  })

  it('reports a missing dependency and a consumer without a client', () => {
    expect(missingPluginDependencies([reactQuery])).toEqual([
      'plugin-react-query needs plugin-ts.',
      'plugin-react-query needs a client plugin, such as plugin-axios or plugin-fetch.',
    ])
  })
})
