import { adapterOas } from '@kubb/adapter-oas'
import type { UserConfig } from '@kubb/core'
import { parserTs, parserTsx } from '@kubb/parser-ts'
import { pluginBarrel, pluginBarrelName } from '@kubb/plugin-barrel'

/**
 * Fills what a user config leaves out: `adapterOas()`, the TypeScript and TSX parsers, `pluginBarrel()`,
 * and `false` for `output.barrel`, `output.format` and `output.lint`.
 */
export function applyDefaults<TInput>(config: UserConfig<TInput>): UserConfig<TInput> {
  const plugins = config.plugins ?? []

  return {
    ...config,
    adapter: config.adapter ?? adapterOas(),
    parsers: config.parsers?.length ? config.parsers : [parserTs(), parserTsx()],
    plugins: plugins.some((plugin) => plugin.meta?.name === pluginBarrelName) ? plugins : [...plugins, pluginBarrel()],
    output: { barrel: false, format: false, lint: false, ...config.output },
  }
}
