import { createKubb } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, test } from 'vitest'
import { pluginBarrel, pluginBarrelName } from './index.ts'

describe('pluginBarrel', () => {
  test('is a plugin that adds no files and does not fail the build', async () => {
    const plugin = pluginBarrel()
    const { success, files } = await createKubb({
      input: './petStore.yaml',
      output: { path: './gen', write: false, barrel: { type: 'named' } },
      adapter: createMockedAdapter(),
      plugins: [plugin],
    }).generate({ throwOnError: false })

    expect(plugin.name).toBe(pluginBarrelName)
    expect(success).toBe(true)
    expect(files).toStrictEqual([])
  })
})
