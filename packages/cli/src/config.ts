import { resolve } from 'node:path'
import process from 'node:process'
import { CONFIG_EXTENSIONS, findConfigFile, loadConfigFile } from '@internals/shared'
import { type CLIOptions, type Config, Diagnostics } from '@kubb/core'
import { toError } from '@internals/utils'
import { type ConfigTrace, traceConfigLoad } from './stamp/record.ts'

export type LoadConfigsOptions = {
  /** Explicit path to the Kubb config file. When omitted, the loader searches up from `process.cwd()`. */
  configPath?: string
  /** OpenAPI input path or URL that overrides `config.input` for this run. */
  input?: string
  /** Watch flag forwarded to the user's `defineConfig` function. */
  watch?: boolean
  /** Log level forwarded to the user's `defineConfig` function. */
  logLevel?: CLIOptions['logLevel']
}

export type LoadConfigsResult = {
  /** Absolute path to the resolved config file. */
  configPath: string
  /** Resolved and normalized Kubb configs, each guaranteed to have a `plugins` array. */
  configs: Array<Config>
  /** `true` when the config file was found by searching and not passed as `configPath`. */
  searched: boolean
  /** What loading the config read. `undefined` on a runtime that cannot record it. */
  trace: ConfigTrace | undefined
}

/** Discovers the Kubb config and resolves it into normalized configs, each guaranteed to have a `plugins` array. */
export async function loadConfigs({ configPath, input, watch, logLevel }: LoadConfigsOptions): Promise<LoadConfigsResult> {
  const file = configPath ? resolve(configPath) : findConfigFile()
  if (!file) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: `No Kubb config found. Looked for kubb.config.* and .kubbrc.* (${CONFIG_EXTENSIONS.join(', ')}) in ${process.cwd()}, its .config/ and configs/ folders, and each parent folder.`,
      help: 'Run `kubb init` to create one, or pass a path with `--config`.',
      location: { kind: 'config' },
    })
  }

  let configs: Array<Config>
  let trace: ConfigTrace | undefined
  try {
    const loaded = await traceConfigLoad(() =>
      loadConfigFile<Config>({
        file,
        cli: { config: configPath, input, watch, logLevel } satisfies CLIOptions,
      }),
    )
    configs = loaded.result
    trace = loaded.trace
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configFailed,
      severity: 'error',
      message: `Config failed loading: ${file}`,
      help: 'Fix the error the config file throws, shown under `caused by:`.',
      location: { kind: 'config' },
      cause: toError(error),
    })
  }

  return { configPath: file, configs: configs.map((item) => ({ ...item, plugins: item.plugins ?? [] })), searched: !configPath, trace }
}
