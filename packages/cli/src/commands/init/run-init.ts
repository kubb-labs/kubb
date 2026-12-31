import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import { ConfigEditOperation, editConfig, generateConfigFile, initDefaults, KUBB_CONFIG_FILENAME, KUBB_PACKAGE_NAME, loadConfigs } from '@internals/shared'
import { exitCodeOf, isInteractiveRun, logBlock, logError, logIntro, logOutro, logStep, logWarn, withSpinner } from '@internals/shared/cli'
import { exists, formatMs, getElapsedMs, pluralize, settled, write } from '@internals/utils'
import { createKubb, Diagnostics, readInstalledPackages, type RegistryEntry } from '@kubb/core'
import { fetchRegistryIndex, incompatibility, installSpec } from '../../registry/registry.ts'
import { Installer } from '../../package-manager/installer.ts'
import { createPackageManager, type PackageManager } from '../../package-manager/package-manager.ts'
import { installRuntimeDependencies, missingRuntimeDependencies, toRuntimeSpecs } from '../../package-manager/runtime-dependencies.ts'
import { addGenerateScript, generateScript } from './generate-script.ts'
import { missingPluginDependencies, resolvePlugins } from './plugin-selection.ts'
import { findSpecFiles, isHttpUrl, readSpecInfo } from './spec-files.ts'
import { version } from '../../../package.json'

async function fetchPlugins(signal: AbortSignal): Promise<Array<RegistryEntry>> {
  const entries = await fetchRegistryIndex({ signal })
  return entries.filter((entry) => entry.kind === 'plugin')
}

/**
 * Thrown when the user cancels a prompt. `run` catches it and returns with exit code 0.
 */
class Canceled extends Error {}

function cancel(message = 'Operation canceled.'): never {
  clack.cancel(message)
  throw new Canceled(message)
}

function unwrap<T>(value: T): Exclude<T, symbol> {
  if (clack.isCancel(value)) cancel()
  return value as Exclude<T, symbol>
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
}

type Choices = {
  inputPath: string
  outputPath: string
  plugins: Array<RegistryEntry>
}

/** The full `kubb.config.ts` for `choices`, with each plugin added the way `kubb add` adds it. */
function buildConfig({ inputPath, outputPath, plugins }: Choices): string {
  const { source, outcomes } = editConfig({
    source: generateConfigFile({ inputPath, outputPath }),
    edits: plugins.map((entry) => ({ operation: ConfigEditOperation.ADD_PLUGIN, plugin: entry.artifact.package })),
    extensions: new Map(plugins.map(({ artifact, manifest }) => [artifact.package, { package: artifact.package, version: artifact.version, manifest }])),
  })
  const failed = outcomes.find((outcome) => !outcome.applied)
  if (failed && !failed.applied && failed.edit.operation === ConfigEditOperation.ADD_PLUGIN) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configEditFailed,
      severity: 'error',
      message: `Could not add ${failed.edit.plugin} to ${KUBB_CONFIG_FILENAME}: ${failed.reason}`,
      help: `Run kubb init without that plugin, then add it with kubb add.`,
    })
  }
  return source
}

/** Generates from the config at `configPath` without a summary, and returns how many files it wrote. */
async function firstRun(configPath: string): Promise<number> {
  const { configs } = await loadConfigs({ configPath })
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

/**
 * Runs the Kubb setup wizard: detects the package manager and specs, asks for the spec, plugins, and
 * output folder, shows the config for review, then installs, writes `kubb.config.ts`, adds a
 * `generate` script, and runs the first generation. After Kubb and the plugins, it installs the
 * `runtimeDependencies` the project lacks as regular dependencies. When that install fails, it warns,
 * keeps the setup, and sets exit code 3. A first generation that fails sets exit code 1.
 * Pass `yes: true` to skip all prompts and print one line per step.
 */
export async function run({ yes, input: inputFlag, output: outputFlag, plugins: pluginsFlag, dryRun }: InitOptions): Promise<void> {
  const cwd = process.cwd()
  const registryRequest = new AbortController()

  if (!yes) logIntro({ title: isInteractiveRun({ yes, dryRun: dryRun.enabled }) ? undefined : 'Set up Kubb' })

  try {
    // Start the registry fetch now but await it only at the plugin step, so the first prompt never waits on the network
    const registry = fetchPlugins(registryRequest.signal)
    void settled(registry)
    const supportedPlugins = async () => (await registry).filter((entry) => !incompatibility(entry.manifest))

    if (!(await exists(path.join(cwd, 'package.json')))) {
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

    const packageManager = await createPackageManager({ cwd })
    const specs = await findSpecFiles(cwd)
    const versions = new Map((await readInstalledPackages({ root: cwd })).map((item) => [item.package, item.version]))
    const runtimeOf = (plugins: Array<RegistryEntry>) =>
      missingRuntimeDependencies({ targets: plugins, versions, installing: [KUBB_PACKAGE_NAME, ...plugins.map((entry) => entry.artifact.package)] })

    if (!yes) {
      logStep(`Package manager  ${packageManager.name}`)
      if (specs[0]) {
        const { version: specVersion, operations } = await readSpecInfo(path.join(cwd, specs[0]))
        const details = [
          specs[0].slice(2),
          specVersion ? `${specVersion.startsWith('2') ? 'Swagger' : 'OpenAPI'} ${specVersion}` : undefined,
          operations === undefined ? undefined : pluralize(operations, 'operation'),
          specs.length > 1 ? `+${specs.length - 1} more` : undefined,
        ]
        logStep(`Found     ${details.filter(Boolean).join(' · ')}`)
      }
    }

    // `--plugins` and `--yes` need the registry before any prompt; the interactive path reads it at the plugin step
    const flagIds = (pluginsFlag ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
    const flagPlugins = flagIds.length ? resolvePlugins({ plugins: await registry, ids: flagIds }) : undefined
    const defaultPlugins = async () => resolvePlugins({ plugins: await registry, ids: initDefaults.plugins })

    let choices: Choices = {
      inputPath: inputFlag ?? specs[0] ?? initDefaults.inputPath,
      outputPath: outputFlag ?? initDefaults.outputPath,
      plugins: flagPlugins ?? (yes ? await defaultPlugins() : []),
    }

    async function askInput(current: string): Promise<string> {
      const choice = specs.length
        ? unwrap(
            await clack.select({
              message: 'Which spec should Kubb read?',
              options: [
                ...specs.map((spec) => ({ value: spec, label: spec, hint: 'found in this repo' })),
                { value: 'url', label: 'A URL' },
                { value: 'file', label: 'Another file' },
              ],
              initialValue: specs.includes(current) ? current : isHttpUrl(current) ? 'url' : 'file',
            }),
          )
        : isHttpUrl(current)
          ? 'url'
          : 'file'
      if (specs.includes(choice)) return choice
      const isUrl = choice === 'url'
      const keepsCurrent = isUrl === isHttpUrl(current) && !specs.includes(current)
      return unwrap(
        await clack.text({
          message: isUrl ? 'Spec URL' : 'Spec path',
          placeholder: isUrl ? 'https://example.com/openapi.yaml' : initDefaults.inputPath,
          ...(keepsCurrent && { initialValue: current }),
          ...(!isUrl && { defaultValue: initDefaults.inputPath }),
          validate: (value) => (isUrl && !isHttpUrl(value ?? '') ? 'Enter an http(s) URL' : undefined),
        }),
      )
    }

    async function askPlugins(previous: Array<RegistryEntry>): Promise<Array<RegistryEntry>> {
      const current = previous.length ? previous : await defaultPlugins()
      const plugins = await supportedPlugins()
      const width = Math.max(...plugins.map((entry) => entry.manifest.displayName.length))
      const nameWidth = Math.max(...plugins.map((entry) => entry.manifest.name.length))
      const values = unwrap(
        await clack.multiselect({
          message: 'What should Kubb generate?',
          options: plugins.map(({ id, manifest }) => ({
            value: id,
            label: `${manifest.displayName.padEnd(width)}  ${styleText('dim', manifest.name.padEnd(nameWidth))}`.trimEnd(),
          })),
          initialValues: current.map((entry) => entry.id),
          required: true,
        }),
      )
      return plugins.filter((entry) => values.includes(entry.id))
    }

    // Flags for all three choices leave nothing to ask or review, as before the review step existed
    const answered = yes || Boolean(inputFlag && outputFlag && flagPlugins)
    // The runtime libraries of the reviewed choices, so their warnings print once per review
    let runtime: Map<string, string> | undefined
    if (!answered) {
      let firstPass = true
      while (true) {
        // The first pass skips the questions a flag answered; "Change a choice" asks them all again.
        choices = {
          inputPath: firstPass && inputFlag ? inputFlag : await askInput(choices.inputPath),
          plugins: firstPass && flagPlugins ? flagPlugins : await askPlugins(choices.plugins),
          outputPath:
            firstPass && outputFlag
              ? outputFlag
              : unwrap(await clack.text({ message: 'Output folder', placeholder: choices.outputPath, defaultValue: choices.outputPath })),
        }
        firstPass = false
        const missing = missingPluginDependencies(choices.plugins.map((entry) => entry.manifest))
        if (missing.length) {
          logWarn(`${missing.join('\n')}\nAdd the missing plugins.`)
          continue
        }
        const config = buildConfig(choices)
        const packages = [KUBB_PACKAGE_NAME, ...choices.plugins.map((entry) => entry.artifact.package)]
        runtime = runtimeOf(choices.plugins)
        logStep(`Review ${KUBB_CONFIG_FILENAME}`)
        logBlock([
          ...config.trimEnd().split('\n'),
          '',
          `${styleText('dim', 'Installs')}  ${packages.join(' ')} with ${packageManager.name}`,
          ...(runtime.size ? [`${styleText('dim', 'Runtime')}   ${toRuntimeSpecs(runtime).join(' ')}`] : []),
        ])
        const configExists = await exists(path.join(cwd, KUBB_CONFIG_FILENAME))
        const confirmed = unwrap(
          await clack.select({
            message: configExists ? `${KUBB_CONFIG_FILENAME} exists. Overwrite it?` : 'Create it?',
            options: [
              { value: true, label: 'Yes' },
              { value: false, label: 'Change a choice' },
            ],
          }),
        )
        if (confirmed) break
      }
    }

    // Check the selection against the plugins' manifests before installing anything
    const missing = missingPluginDependencies(choices.plugins.map((entry) => entry.manifest))
    if (missing.length) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.missingDependency,
        severity: 'error',
        message: `${missing.join('\n')}\nAdd the missing plugins and run kubb init again.`,
      })
    }

    const configPath = path.join(cwd, KUBB_CONFIG_FILENAME)
    if (answered && !yes && (await exists(configPath))) {
      const overwrite = unwrap(await clack.confirm({ message: `${KUBB_CONFIG_FILENAME} exists. Overwrite it?`, initialValue: false }))
      if (!overwrite) cancel('Keeping existing configuration.')
    }

    // Install `kubb` at the running CLI's version and each plugin at the version the registry pins
    const packagesToInstall = [`${KUBB_PACKAGE_NAME}@${version}`, ...choices.plugins.map((entry) => installSpec(entry.artifact))]
    const packageNames = [KUBB_PACKAGE_NAME, ...choices.plugins.map((entry) => entry.artifact.package)]
    const installer = new Installer({ packageManager, dryRun, plain: yes })
    await installer.install({ packages: packagesToInstall, names: yes ? packageNames.join(' ') : pluralize(packagesToInstall.length, 'package') })
    const runtimeLibraries = runtime ?? runtimeOf(choices.plugins)
    const runtimeFailed = !(await installRuntimeDependencies({
      runtime: runtimeLibraries,
      installer,
      install: (packages) => installer.install({ packages, names: [...runtimeLibraries.keys()].join(' '), mode: 'prod' }),
    }))
    if (runtimeFailed) logWarn(`Add ${toRuntimeSpecs(runtimeLibraries).join(' ')} to your app's dependencies.`)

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

    const scriptAdded = await dryRun.run(() => addGenerateScript(cwd), {
      message: 'add a generate script to package.json',
      resolve: async () => (await generateScript(cwd)) === undefined,
    })
    if (scriptAdded && !yes) logStep('Added "generate": "kubb generate" to package.json')

    const script = scriptAdded ? 'kubb generate' : await generateScript(cwd)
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
    } catch (error) {
      logError(error instanceof Error ? error.message : String(error))
      const message = `Kubb is set up, but the first run failed. Fix the error, then run ${generateCommand({ packageManager, script, watch: false })}.`
      if (yes) console.log(message)
      else logOutro(styleText('yellow', message))
      process.exitCode = 1
      return
    }

    if (yes) {
      console.log(`Kubb is set up. Run ${generateCommand({ packageManager, script, watch: false })} after changing the spec.`)
      return
    }
    logOutro(`${styleText('green', '✓ Kubb is set up')}\n   ${styleText('dim', 'Next')}  ${generateCommand({ packageManager, script, watch: true })}`)
  } catch (error) {
    if (error instanceof Canceled) {
      // A request that is still open would keep the process alive after the cancel message.
      registryRequest.abort()
      return
    }
    logError(styleText('red', 'An error occurred during initialization'))
    logError(Diagnostics.format(Diagnostics.from(error)).join('\n'))
    process.exitCode = exitCodeOf(error)
  }
}
