import { stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PossibleConfig } from '@kubb/core'
import type { Config } from 'kubb/kit'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, {
  jsx: {
    runtime: 'automatic',
    importSource: '@kubb/renderer-jsx',
  },
  moduleCache: false,
})

/**
 * Extracts the module specifier Node couldn't resolve from a `MODULE_NOT_FOUND` error message,
 * e.g. `Cannot find module '@kubb/plugin-ts'` → `@kubb/plugin-ts`.
 */
function getMissingModule(error: NodeJS.ErrnoException): string | undefined {
  return /Cannot find module '([^']+)'/.exec(error.message ?? '')?.[1]
}

/**
 * Imports the config module fresh. jiti hands an ESM `.js` or `.mjs` file to Node's own `import()`,
 * whose cache ignores `moduleCache: false`, so a config Studio just saved would load as it was on
 * boot. A query that changes with the file's mtime gives Node a new URL to load each time it changes.
 */
async function importConfig(absolutePath: string): Promise<unknown> {
  // A missing file goes through jiti too, for its `MODULE_NOT_FOUND` error the caller explains.
  const mtimeMs = /\.m?js$/.test(absolutePath)
    ? await stat(absolutePath).then(
        (stats) => stats.mtimeMs,
        () => undefined,
      )
    : undefined
  if (mtimeMs === undefined) return jiti.import(absolutePath, { default: true })
  return import(`${pathToFileURL(absolutePath).href}?mtime=${mtimeMs}`).then((mod) => mod.default)
}

/**
 * Loads the Kubb config at `configPath` and returns every config it defines, in source order.
 *
 * The runner is pointed at one explicit file by `KUBB_RUNNER_CONFIG`, so there is no discovery here:
 * that is the CLI's job, and the two hosts resolve config their own way on purpose.
 */
export async function loadConfigs(configPath: string): Promise<Array<Config>> {
  const absolutePath = path.resolve(configPath)

  try {
    const mod = (await importConfig(absolutePath)) as PossibleConfig
    const resolved = await (typeof mod === 'function' ? mod() : mod)
    const configs = Array.isArray(resolved) ? resolved : [resolved]

    if (!configs[0]) {
      throw new Error(`No config exported from "${absolutePath}"`)
    }

    return configs.map((config) => ({ ...config, plugins: config.plugins ?? [] }))
  } catch (error) {
    const e = error as NodeJS.ErrnoException
    const isModuleNotFound = e.code === 'MODULE_NOT_FOUND' || e.code === 'ERR_MODULE_NOT_FOUND'
    const missingModule = isModuleNotFound ? getMissingModule(e) : undefined

    let message = e.message ?? String(error)
    if (missingModule === absolutePath) {
      message = `No Kubb config found at "${absolutePath}". By default the runner loads "data/kubb.config.ts" relative to KUBB_RUNNER_ROOT (the working directory when unset), which resolves to the sample config shipped in this repo. Set KUBB_RUNNER_CONFIG (and KUBB_RUNNER_ROOT if the path is relative) to point at a kubb.config.ts that exists in this deployment.`
    }
    if (missingModule && missingModule !== absolutePath) {
      message = `Kubb config at "${absolutePath}" imports "${missingModule}", which is not installed in this deployment. Install it (e.g. \`npm install ${missingModule}\`), or let Studio add it with \`kubb add\` (KUBB_RUNNER_ALLOW_INSTALL).`
    }

    // Only the message crosses the RPC to Studio, so the reason goes in it rather than in `cause`.
    throw new Error(`Config failed loading: ${message}`, { cause: error })
  }
}
