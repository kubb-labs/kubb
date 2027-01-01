import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import { initDefaults, KUBB_CONFIG_FILENAME, KUBB_PACKAGE_NAME, loadConfigs } from '@kubb/core/internal'
import { exitCodeOf, isInteractiveRun, logError, logIntro, logOutro, logStep, logWarn, withSpinner } from '@kubb/core/internal/terminal'
import { exists, formatMs, getElapsedMs, getErrorMessage, loadModule, pluralize, settled, write } from '@internals/utils'
import { createKubb, Diagnostics, readInstalledPackages, type RegistryEntry } from '@kubb/core'
import { fetchRegistryIndex, incompatibility, installSpec } from '../../registry/registry.ts'
import { createReport } from '../../ui/command-summary.ts'
import type { CommandResult, Report } from '../../ui/command-summary.ts'
import { Installer } from '../../package-manager/installer.ts'
import { createPackageManager, type PackageManager } from '../../package-manager/package-manager.ts'
import { installRuntimeDependencies, missingRuntimeDependencies, toRuntimeSpecs } from '../../package-manager/runtime-dependencies.ts'
import { addGenerateScript, generateScript } from './package-script.ts'
import { buildConfig, cancel, Canceled, type Choices, reviewChoices, unwrap } from './init-choices.ts'
import { missingPluginDependencies, resolvePlugins } from './plugin-selection.ts'
import { findSpecFiles, readSpecInfo } from './spec-files.ts'
import { version } from '../../../package.json'

async function fetchPlugins(signal: AbortSignal): Promise<Array<RegistryEntry>> {
  const entries = await fetchRegistryIndex({ signal })
  return entries.filter((entry) => entry.kind === 'plugin')
}

export type InitOptions = {
  /**
   * When `true`, skips all interactive prompts and uses the detected or default values.
   */
  yes: boolean
  /**
   * Input path flag value from `--input`. When provided, skips the input prompt.
   */
  input?: string | undefined
  /**
   * Output directory flag value from `--output`. When provided, skips the output prompt.
   */
  output?: string | undefined
  /**
   * Comma-separated plugin list from `--plugins`, e.g. `'plugin-ts,zod'`. When provided, skips the plugin selection prompt.
   */
  plugins?: string | undefined
  /**
   * Dry-run extension from `@gunshi/plugin-dryrun`. When enabled, package installation, file
   * writes, and the first run are skipped.
   */
  dryRun: DryRunExtension
  /**
   * Prints nothing and returns the result, for `--json`. Needs `yes`.
   */
  json?: boolean | undefined
}

/** Generates from the config at `configPath` without a summary, and returns how many files it wrote. */
async function firstRun(configPath: string): Promise<number> {
  const { configs } = await loadConfigs({ configPath, loadModule })
  let files = 0
  for (const config of configs) {
    const result = await createKubb(config).generate({ throwOnError: false })
    if (!result.success) {
      const errors = Diagnostics.errors(result.diagnostics)
      // Keep the first error's code so the failure reports and groups like a `kubb generate` failure.
      throw new Diagnostics.Error({
        code: errors[0]?.code ?? Diagnostics.code.unknown,
        severity: 'error',
        message: errors.map((diagnostic) => diagnostic.message).join('\n'),
      })
    }
    files += result.files.length
  }
  return files
}

/** The command that runs `kubb generate`: the `generate` script when it runs Kubb, otherwise `npx kubb generate`. */
function generateCommand({ packageManager, script, watch }: { packageManager: PackageManager; script: string | undefined; watch: boolean }): string {
  if (script !== 'kubb generate') return `npx kubb generate${watch ? ' --watch' : ''}`
  return packageManager.command('run', watch ? ['generate', '--watch'] : ['generate'])
}

/** State the steps after the choices share. */
type Setup = {
  cwd: string
  yes: boolean
  dryRun: DryRunExtension
  /**
   * Set for a run that prints JSON: the closing line is then recorded instead of printed.
   */
  report?: Report | undefined
  packageManager: PackageManager
  choices: Choices
}

/** Creates `package.json` with the detected package manager when the project has none. Asks first unless `yes`. */
async function ensurePackageJson({ cwd, yes, dryRun }: Pick<Setup, 'cwd' | 'yes' | 'dryRun'>): Promise<void> {
  if (await exists(path.join(cwd, 'package.json'))) return
  if (!yes) {
    const shouldInit = unwrap(await clack.confirm({ message: 'No package.json found. Would you like to create one?', initialValue: true }))
    if (!shouldInit) cancel()
  }

  const packageManager = await createPackageManager({ cwd })
  await withSpinner({
    message: `Initializing package.json with ${packageManager.name}`,
    promise: dryRun.run(() => packageManager.init(), { message: 'create package.json' }),
    done: () => `Created package.json with ${packageManager.name}`,
    failed: 'Could not create package.json',
    plain: yes,
  })
}

/** Prints the detected package manager and, when the project has a spec, what the first one holds. */
async function logDetected({ cwd, packageManager, specs }: { cwd: string; packageManager: PackageManager; specs: Array<string> }): Promise<void> {
  logStep(`Package manager  ${packageManager.name}`)
  if (!specs[0]) return
  const { version: specVersion, operations } = await readSpecInfo(path.join(cwd, specs[0]))
  const details = [
    specs[0].slice(2),
    specVersion ? `${specVersion.startsWith('2') ? 'Swagger' : 'OpenAPI'} ${specVersion}` : undefined,
    operations === undefined ? undefined : pluralize(operations, 'operation'),
    specs.length > 1 ? `+${specs.length - 1} more` : undefined,
  ]
  logStep(`Found     ${details.filter(Boolean).join(' · ')}`)
}

/** The registry plugins named by `--plugins`, or `undefined` without the flag. */
async function resolveFlagPlugins({
  pluginsFlag,
  registry,
}: {
  pluginsFlag: string | undefined
  registry: Promise<Array<RegistryEntry>>
}): Promise<Array<RegistryEntry> | undefined> {
  const flagIds = (pluginsFlag ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  return flagIds.length ? resolvePlugins({ plugins: await registry, ids: flagIds }) : undefined
}

/** Checks the selection against the plugins' manifests, and throws when a plugin's dependency is not selected. */
function assertPluginDependencies(plugins: Array<RegistryEntry>): void {
  const missing = missingPluginDependencies(plugins.map((entry) => entry.manifest))
  if (missing.length) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `${missing.join('\n')}\nAdd the missing plugins and run kubb init again.`,
    })
  }
}

/**
 * Installs Kubb and the chosen plugins, then the runtime libraries the project lacks. Warns when the
 * runtime install fails. `runtime` is called after the first install.
 */
async function installPackages({ yes, dryRun, packageManager, choices, runtime }: Setup & { runtime: () => Map<string, string> }): Promise<void> {
  // Install `kubb` at the running CLI's version and each plugin at the version the registry pins
  const packagesToInstall = [`${KUBB_PACKAGE_NAME}@${version}`, ...choices.plugins.map((entry) => installSpec(entry.artifact))]
  const packageNames = [KUBB_PACKAGE_NAME, ...choices.plugins.map((entry) => entry.artifact.package)]
  const installer = new Installer({ packageManager, dryRun, plain: yes })
  await installer.install({ packages: packagesToInstall, names: yes ? packageNames.join(' ') : pluralize(packagesToInstall.length, 'package') })
  const runtimeLibraries = runtime()
  const runtimeFailed = !(await installRuntimeDependencies({
    runtime: runtimeLibraries,
    installer,
    install: (packages) => installer.install({ packages, names: [...runtimeLibraries.keys()].join(' '), mode: 'prod' }),
  }))
  if (runtimeFailed) logWarn(`Add ${toRuntimeSpecs(runtimeLibraries).join(' ')} to your app's dependencies.`)
}

async function writeConfig({ yes, dryRun, choices, configPath }: Setup & { configPath: string }): Promise<void> {
  await withSpinner({
    message: `Writing ${KUBB_CONFIG_FILENAME}`,
    promise: dryRun.run(
      async () => {
        await write(configPath, buildConfig(choices))
      },
      { message: `write ${KUBB_CONFIG_FILENAME}` },
    ),
    done: () => `Wrote ${KUBB_CONFIG_FILENAME}`,
    failed: `Could not write ${KUBB_CONFIG_FILENAME}`,
    plain: yes,
  })
}

/** Adds a `generate` script to `package.json` when it has none, and returns the script the project ends up with. */
async function ensureGenerateScript({ cwd, yes, dryRun }: Pick<Setup, 'cwd' | 'yes' | 'dryRun'>): Promise<string | undefined> {
  const scriptAdded = await dryRun.run(() => addGenerateScript(cwd), {
    message: 'add a generate script to package.json',
    resolve: async () => (await generateScript(cwd)) === undefined,
  })
  if (scriptAdded && !yes) logStep('Added "generate": "kubb generate" to package.json')

  return scriptAdded ? 'kubb generate' : generateScript(cwd)
}

/**
 * Runs the first generation. When it fails, logs the error and how to retry, sets exit code 1, and
 * returns `false`.
 */
async function runFirstGeneration({
  yes,
  dryRun,
  report,
  packageManager,
  choices,
  configPath,
  script,
}: Setup & { configPath: string; script: string | undefined }): Promise<boolean> {
  const runStart = process.hrtime()
  try {
    await dryRun.run(
      () =>
        withSpinner({
          message: 'Running the first generation',
          promise: firstRun(configPath),
          done: (files) =>
            yes
              ? `Generated ${pluralize(files, 'file')} in ${choices.outputPath}`
              : `First run  ${pluralize(files, 'file')} in ${choices.outputPath} · ${formatMs(getElapsedMs(runStart))}`,
          failed: 'First run failed',
          plain: yes,
        }),
      { message: 'run the first generation', resolve: () => 0 },
    )
    return true
  } catch (error) {
    logError(error instanceof Error ? error.message : String(error))
    const message = `Kubb is set up, but the first run failed. Fix the error, then run ${generateCommand({ packageManager, script, watch: false })}.`
    process.exitCode = 1
    if (report) {
      report.summary()('First run failed', 'warning', [message])

      return false
    }
    if (yes) {
      console.log(message)

      return false
    }
    logOutro(styleText('yellow', message))

    return false
  }
}

/** Installs, writes the config, adds the `generate` script, runs the first generation, and prints the closing line. */
async function applyChoices(setup: Setup & { runtime: () => Map<string, string>; configPath: string }): Promise<void> {
  const { cwd, yes, report, packageManager, choices, configPath } = setup
  await installPackages(setup)
  await writeConfig(setup)
  const script = await ensureGenerateScript(setup)
  if (!(await runFirstGeneration({ ...setup, configPath, script }))) return

  if (report) {
    report.summary()(setup.dryRun.enabled ? 'Setup planned' : 'Kubb is set up', setup.dryRun.enabled ? 'planned' : 'success', [
      `Config  ${path.relative(cwd, configPath)}`,
      `Input  ${choices.inputPath}`,
      `Output  ${choices.outputPath}`,
      `Plugins  ${choices.plugins.map((entry) => entry.artifact.package).join(', ') || 'none'}`,
      `Next  ${generateCommand({ packageManager, script, watch: false })}`,
    ])

    return
  }
  if (yes) {
    console.log(`Kubb is set up. Run ${generateCommand({ packageManager, script, watch: false })} after changing the spec.`)
    return
  }
  logOutro(`${styleText('green', '✓ Kubb is set up')}\n   ${styleText('dim', 'Next')}  ${generateCommand({ packageManager, script, watch: true })}`)
}

/** The wizard's steps in order. Throws `Canceled` when the user cancels a prompt. */
async function setUp({
  cwd,
  signal,
  yes,
  input: inputFlag,
  output: outputFlag,
  plugins: pluginsFlag,
  dryRun,
  report,
}: InitOptions & { cwd: string; signal: AbortSignal; report: Report | undefined }): Promise<void> {
  // Start the registry fetch now but await it only at the plugin step, so the first prompt never waits on the network
  const registry = fetchPlugins(signal)
  void settled(registry)
  const supportedPlugins = async () => (await registry).filter((entry) => !incompatibility(entry.manifest))

  await ensurePackageJson({ cwd, yes, dryRun })

  const packageManager = await createPackageManager({ cwd })
  const specs = await findSpecFiles(cwd)
  const versions = new Map((await readInstalledPackages({ root: cwd })).map((item) => [item.package, item.version]))
  const runtimeOf = (plugins: Array<RegistryEntry>) =>
    missingRuntimeDependencies({ targets: plugins, versions, installing: [KUBB_PACKAGE_NAME, ...plugins.map((entry) => entry.artifact.package)] })

  if (!yes) await logDetected({ cwd, packageManager, specs })

  // `--plugins` and `--yes` need the registry before any prompt; the interactive path reads it at the plugin step
  const flagPlugins = await resolveFlagPlugins({ pluginsFlag, registry })
  const defaultPlugins = async () => resolvePlugins({ plugins: await registry, ids: initDefaults.plugins })

  const initial: Choices = {
    inputPath: inputFlag ?? specs[0] ?? initDefaults.inputPath,
    outputPath: outputFlag ?? initDefaults.outputPath,
    plugins: flagPlugins ?? (yes ? await defaultPlugins() : []),
  }

  // Flags for all three choices leave nothing to ask or review, as before the review step existed
  const answered = yes || Boolean(inputFlag && outputFlag && flagPlugins)
  const reviewed = answered
    ? undefined
    : await reviewChoices({
        cwd,
        specs,
        packageManager,
        flags: { inputPath: inputFlag, outputPath: outputFlag, plugins: flagPlugins },
        initial,
        defaultPlugins,
        supportedPlugins,
        runtimeOf,
      })
  const choices = reviewed?.choices ?? initial

  // Check the selection against the plugins' manifests before installing anything
  assertPluginDependencies(choices.plugins)

  const configPath = path.join(cwd, KUBB_CONFIG_FILENAME)
  if (answered && !yes && (await exists(configPath))) {
    const overwrite = unwrap(await clack.confirm({ message: `${KUBB_CONFIG_FILENAME} exists. Overwrite it?`, initialValue: false }))
    if (!overwrite) cancel('Keeping existing configuration.')
  }

  await applyChoices({ cwd, yes, dryRun, report, packageManager, choices, configPath, runtime: () => reviewed?.runtime ?? runtimeOf(choices.plugins) })
}

/**
 * Runs the Kubb setup wizard: detects the package manager and specs, asks for the spec, plugins, and
 * output folder, shows the config for review, then installs, writes `kubb.config.ts`, adds a
 * `generate` script, and runs the first generation. After Kubb and the plugins, it installs the
 * `runtimeDependencies` the project lacks as regular dependencies. When that install fails, it warns,
 * keeps the setup, and sets exit code 3. A first generation that fails sets exit code 1.
 * Pass `yes: true` to skip all prompts and print one line per step.
 */
export async function run(options: InitOptions): Promise<CommandResult | undefined> {
  const { yes, dryRun, json = false } = options
  const cwd = process.cwd()
  const report = json ? createReport() : undefined
  const result = () => report?.result({ dryRun: dryRun.enabled })
  const registryRequest = new AbortController()

  if (!yes) logIntro({ title: isInteractiveRun({ yes, dryRun: dryRun.enabled }) ? undefined : 'Set up Kubb' })

  try {
    await setUp({ ...options, cwd, signal: registryRequest.signal, report })
  } catch (error) {
    if (error instanceof Canceled) {
      // A request that is still open would keep the process alive after the cancel message.
      registryRequest.abort()
      return result()
    }
    logError(styleText('red', 'An error occurred during initialization'))
    logError(Diagnostics.format(Diagnostics.from(error)).join('\n'))
    report?.summary()('Setup failed', 'failed', [getErrorMessage(error)])
    process.exitCode = exitCodeOf(error)
  }

  return result()
}
