import { adapterOas } from '@kubb/adapter-oas'
import type { UserConfig } from '@kubb/core'

/**
 * Fills what a user config leaves out: `adapterOas()`, and `false` for `output.barrel`, `output.format` and `output.lint`.
 */
export function applyDefaults<TInput>(config: UserConfig<TInput>): UserConfig<TInput> {
  return {
    ...config,
    adapter: config.adapter ?? adapterOas(),
    output: { barrel: false, format: false, lint: false, ...config.output },
  }
}
