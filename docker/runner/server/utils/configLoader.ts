import { stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PossibleConfig } from '@kubb/core'
import type { Config } from 'kubb/kit'
import { createJiti, type Jiti } from 'jiti'

export type ConfigLoaderOptions = {
  /**
   * The config file to load, resolved against the working directory when relative.
   */
  configPath: string
}

/**
 * Extracts the module specifier Node couldn't resolve from a `MODULE_NOT_FOUND` error message,
 * e.g. `Cannot find module '@kubb/plugin-ts'` → `@kubb/plugin-ts`.
 */
function getMissingModule(error: NodeJS.ErrnoException): string | undefined {
  const isModuleNotFound = error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND'

  return isModuleNotFound ? /Cannot find module '([^']+)'/.exec(error.message ?? '')?.[1] : undefined
}

/**
 * Loads one Kubb config file, fresh on every `load()`.
 *
 * The runner is pointed at one explicit file by `KUBB_RUNNER_CONFIG`, so there is no discovery here:
 * that is the CLI's job, and the two hosts resolve config their own way on purpose.
 */
class ConfigLoader {
  #path: string
  #jiti: Jiti = createJiti(import.meta.url, {
    jsx: {
      runtime: 'automatic',
      importSource: '@kubb/renderer-jsx',
    },
    moduleCache: false,
  })

  constructor({ configPath }: ConfigLoaderOptions) {
    this.#path = path.resolve(configPath)
  }

  /**
   * Returns every config the file defines, in source order.
   */
  async load(): Promise<Array<Config>> {
    try {
      const mod = (await this.#import()) as PossibleConfig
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

  /**
   * Imports the config module fresh. jiti hands an ESM `.js` or `.mjs` file to Node's own `import()`,
   * whose cache ignores `moduleCache: false`, so a config Studio just saved would load as it was on
   * boot. A query that changes with the file's mtime gives Node a new URL to load each time it changes.
   */
  async #import(): Promise<unknown> {
    // A missing file goes through jiti too, for its `MODULE_NOT_FOUND` error that `#explain` rewrites.
    const mtimeMs = /\.m?js$/.test(this.#path)
      ? await stat(this.#path).then(
          (stats) => stats.mtimeMs,
          () => undefined,
        )
      : undefined
    if (mtimeMs === undefined) return this.#jiti.import(this.#path, { default: true })

    const mod = await import(`${pathToFileURL(this.#path).href}?mtime=${mtimeMs}`)

    return mod.default
  }

  #explain(error: unknown): string {
    const cause = error as NodeJS.ErrnoException
    const missingModule = getMissingModule(cause)

    if (missingModule === this.#path) {
      return `No Kubb config found at "${this.#path}". By default the runner loads "data/kubb.config.ts" relative to KUBB_RUNNER_ROOT (the working directory when unset), which resolves to the sample config shipped in this repo. Set KUBB_RUNNER_CONFIG (and KUBB_RUNNER_ROOT if the path is relative) to point at a kubb.config.ts that exists in this deployment.`
    }
    if (missingModule) {
      return `Kubb config at "${this.#path}" imports "${missingModule}", which is not installed in this deployment. Install it (e.g. \`npm install ${missingModule}\`), or let Studio add it with \`kubb add\` (KUBB_RUNNER_ALLOW_ADD).`
    }

    return cause.message ?? String(error)
  }
}

export type { ConfigLoader }

export function createConfigLoader(options: ConfigLoaderOptions): ConfigLoader {
  return new ConfigLoader(options)
}
