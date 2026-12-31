import path from 'node:path'
import type { PossibleConfig } from '@kubb/core'
import { loadModule } from '@kubb/studio'
import type { Config } from 'kubb/kit'

export type ConfigLoaderOptions = {
  configPath: string
}

/**
 * Extracts the module specifier Node couldn't resolve from a `MODULE_NOT_FOUND` error message,
 * e.g. `Cannot find module '@kubb/plugin-ts'` → `@kubb/plugin-ts`.
 */
function getMissingModule(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error)) return undefined
  const isModuleNotFound = error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND'

  return isModuleNotFound ? /Cannot find module '([^']+)'/.exec(error.message)?.[1] : undefined
}

/** Whether `error` is the file system reporting that the file at `filePath` does not exist. */
function isMissingFile(error: unknown, filePath: string): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT' && 'path' in error && error.path === filePath
}

/**
 * Loads one Kubb config file, fresh on every `load()`.
 *
 * The runner is pointed at one explicit file by `KUBB_RUNNER_CONFIG`, so there is no discovery here:
 * that is the CLI's job, and the two hosts resolve config their own way on purpose.
 */
class ConfigLoader {
  readonly #path: string

  constructor({ configPath }: ConfigLoaderOptions) {
    this.#path = path.resolve(configPath)
  }

  /** Returns every config the file defines, in source order. */
  async load(): Promise<Array<Config>> {
    try {
      // The loader the CLI uses, so a config that runs under `kubb generate` loads the same way here.
      // It evaluates the file again on every load, which picks up a config Studio just saved.
      const mod = await loadModule<PossibleConfig>(this.#path, { default: true })
      const resolved = await (typeof mod === 'function' ? mod() : mod)
      const configs = Array.isArray(resolved) ? resolved : [resolved]

      if (!configs[0]) {
        throw new Error(`No config exported from "${this.#path}"`)
      }

      return configs.map((config) => ({ ...config, plugins: config.plugins ?? [] }))
    } catch (error) {
      // Only the message crosses the RPC to Studio, so the reason goes in it rather than in `cause`.
      throw new Error(`Config failed loading: ${this.#explain(error)}`, { cause: error })
    }
  }

  #explain(error: unknown): string {
    const missingModule = getMissingModule(error)

    if (missingModule === this.#path || isMissingFile(error, this.#path)) {
      return `No Kubb config found at "${this.#path}". By default the runner loads "data/kubb.config.ts" relative to KUBB_RUNNER_ROOT (the working directory when unset), which resolves to the sample config shipped in this repo. Set KUBB_RUNNER_CONFIG (and KUBB_RUNNER_ROOT if the path is relative) to point at a kubb.config.ts that exists in this deployment.`
    }
    if (missingModule) {
      return `Kubb config at "${this.#path}" imports "${missingModule}", which is not installed in this deployment. Install it (e.g. \`npm install ${missingModule}\`), or let Studio add it with \`kubb add\` (KUBB_RUNNER_ALLOW_ADD).`
    }

    return error instanceof Error ? error.message : String(error)
  }
}

export type { ConfigLoader }

export function createConfigLoader(options: ConfigLoaderOptions): ConfigLoader {
  return new ConfigLoader(options)
}
