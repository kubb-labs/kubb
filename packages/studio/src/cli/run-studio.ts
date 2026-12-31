import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { defaultStudioUrl, loadConfigs } from '@kubb/core/internal'
import { exitCodeOf, logIntro, nameProcess, trackRun } from '@kubb/core/internal/terminal'
import { loadModule } from '@internals/utils'
import type { CLIOptions, Config } from '@kubb/core'
import { Diagnostics } from '@kubb/core'
import { version } from '../../package.json'
import type { RunnerPermission } from '../protocol.ts'
import { type studioPermissionArgs, toRunnerPermissions } from './commands/command-args.ts'
import { CredentialStore } from './credentials.ts'

export type StudioOptions = {
  /**
   * Current `@kubb/studio` version, reported to Studio and used for the telemetry payload.
   */
  version: string
  configPath?: string | undefined
  /**
   * Base URL of the Studio instance, for a self-hosted deployment. Resolved before it reaches here,
   * since stored credentials are bound to it.
   */
  studioUrl: string
  /**
   * What Studio may do in this project. Each flag grants outright; the rest are asked once per
   * project through {@link resolvePermissions}.
   */
  permission: Record<RunnerPermission, boolean>
  /**
   * Whether to open the approval page in a browser during pairing.
   */
  autoOpen: boolean
  logLevel?: CLIOptions['logLevel'] | undefined
}

/** The flags a `kubb studio` subcommand parsed; each one is optional since a subcommand declares only the flags it uses. */
export type StudioValues = {
  config?: string | undefined
  url?: string | undefined
  open?: boolean | undefined
  /** `kubb studio start --attach`: stay in this terminal instead of starting the background worker. */
  attach?: boolean | undefined
  /** `kubb studio run --detach`: start the background worker instead of staying in this terminal. */
  detach?: boolean | undefined
  logLevel?: CLIOptions['logLevel'] | undefined
} & Partial<Record<keyof typeof studioPermissionArgs, boolean>>

/**
 * Loads the project's Kubb config the same way `kubb generate` does, one entry per `defineConfig(...)` entry.
 */
export async function loadProjectConfigs(options: Pick<StudioOptions, 'configPath' | 'logLevel'>): Promise<{ configPath: string; configs: Array<Config> }> {
  const { configPath, configs } = await loadConfigs({ configPath: options.configPath, logLevel: options.logLevel, loadModule })

  if (!configs.length) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: 'Config not defined, create a kubb.config.ts or pass it with --config',
    })
  }

  // `loadConfigs` resolves this to an absolute path. Relativized here, once, so the permission prompt
  // and Studio both show the project-relative form. Studio gets the absolute project root on its own,
  // for the links that open a file in a local editor.
  return { configPath: path.relative(process.cwd(), configPath) || configPath, configs }
}

/**
 * Runs a Studio command from its parsed flags: builds the {@link StudioOptions}, prints the intro,
 * and reports the run to telemetry. A failure is printed and sets the exit code instead of throwing.
 */
export async function runStudio(
  values: StudioValues,
  action: (options: StudioOptions) => Promise<unknown>,
  { block = false, json = false }: { block?: boolean | undefined; json?: boolean | undefined } = {},
): Promise<void> {
  nameProcess()
  const options: StudioOptions = {
    version,
    configPath: values.config,
    // Without `--url`, a project keeps talking to the Studio it paired with.
    studioUrl: values.url ?? (await new CredentialStore().readStudioUrl()) ?? defaultStudioUrl,
    permission: toRunnerPermissions(values),
    autoOpen: values.open ?? true,
    logLevel: values.logLevel,
  }
  const report = trackRun({ command: 'studio', hrStart: process.hrtime(), version })

  try {
    if (options.logLevel !== 'silent' && !json) {
      logIntro({
        warning: styleText('yellow', 'This feature is still under development, use with caution'),
        block,
      })
    }

    await action(options)

    await report({ status: 'success' })
  } catch (error) {
    const diagnostic = Diagnostics.from(error)
    await report({ status: 'failed', diagnostics: [diagnostic] })
    console.error(Diagnostics.format(diagnostic).join('\n'))
    process.exitCode = exitCodeOf(error)
  }
}
