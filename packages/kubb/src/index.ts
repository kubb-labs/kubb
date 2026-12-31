import { createKubb as createCoreKubb, type Kubb, type KubbOptions, type MultiKubb, type UserConfig } from '@kubb/core'
import { defineConfig } from './config.ts'

export { defineConfig } from './config.ts'
export type {
  BarrelType,
  Config,
  ConfigGenerateResult,
  GenerateConfigsOptions,
  GenerateOptions,
  GenerateResult,
  Kubb,
  KubbOptions,
  MultiKubb,
  UserConfig,
} from '@kubb/core'

/**
 * Creates a Kubb instance for one config or an array of them, with the same defaults as `defineConfig`. With an array,
 * `generate()` yields a result per config.
 *
 * @example
 * ```ts
 * const { files } = await createKubb(config).generate()
 * ```
 *
 * @example An array of configs
 * ```ts
 * for await (const { success } of createKubb([configA, configB]).generate()) if (!success) process.exitCode = 1
 * ```
 */
export function createKubb(config: UserConfig, options?: KubbOptions): Kubb
export function createKubb(configs: Array<UserConfig>, options?: KubbOptions): MultiKubb
export function createKubb(input: UserConfig | Array<UserConfig>, options?: KubbOptions): Kubb | MultiKubb {
  return Array.isArray(input) ? createCoreKubb(defineConfig(input), options) : createCoreKubb(defineConfig(input), options)
}
