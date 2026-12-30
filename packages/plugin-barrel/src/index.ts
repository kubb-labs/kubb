import { defineExtension } from '@kubb/core'
import { version } from '../package.json'

export type { BarrelConfig, BarrelType, PluginBarrelConfig } from '@kubb/core'

/**
 * @deprecated Barrel files are built into Kubb. Remove `pluginBarrel()` from `plugins` and set `output.barrel` instead.
 */
export const pluginBarrelName = 'plugin-barrel'

/**
 * Does nothing. Kubb writes the barrel files itself, from `output.barrel` of the config and of each plugin.
 *
 * @deprecated Remove `pluginBarrel()` from `plugins` and set `output.barrel` instead.
 * @example
 * ```ts
 * import { defineConfig } from 'kubb/config'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: 'src/gen', barrel: { type: 'named' } },
 * })
 * ```
 */
export const pluginBarrel = defineExtension({
  kind: 'plugin',
  meta: { name: pluginBarrelName, version },
  setup() {},
})
