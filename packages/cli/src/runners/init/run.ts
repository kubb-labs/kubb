import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import { resolveCommand } from 'package-manager-detector'
import { ConfigEditOperation, editConfig, generateConfigFile, initDefaults, KUBB_CONFIG_FILENAME, KUBB_PACKAGE_NAME } from '@internals/shared'
import { exists, formatMs, getElapsedMs, write } from '@internals/utils'
import { createKubb, Diagnostics, type RegistryEntry } from '@kubb/core'
import { loadConfigs } from '../../config.ts'
import { isHttpUrl, pluralize } from '../../ui/text.ts'
import { isInteractiveRun, logIntro, logOutro } from '../../ui/intro.ts'
import { logBlock, logStep, logWarn, reportError } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { fetchRegistryIndex, incompatibility, installSpec, registryUrl } from '../../utils/registry.ts'
import { installWithSpinner } from '../installWithSpinner.ts'
import {
  addGenerateScript,
  detectPackageManager,
  findPlugin,
  findSpecFiles,
  generateScript,
  initPackageJson,
  installPackages,
  missingPluginDependencies,
  type PackageManagerInfo,
  parsePluginsFlag,
  readSpecInfo,
} from './utils.ts'
import { version } from '../../../package.json'

/** Thrown when the user cancels a prompt. `run` catches it and ends without changing anything more. */
class InitCanceledError extends Error {
  constructor(message = 'Operation canceled.') {
    super(message)
    this.name = 'InitCanceledError'
  }
}

function cancel(message?: string): never {
  throw new InitCanceledError(message)
}

function unwrap<T>(value: T): Exclude<T, symbol> {
  if (clack.isCancel(value)) cancel()
  return value as Exclude<T, symbol>
}

/**
 * Stops before anything changes when `kubb.config.ts` exists and the run may not overwrite it.
 * `--force` overwrites it. `--yes` without `--force` fails, and a run whose flags answer every
 * question asks first. An interactive run asks at its review step, so `reviewed` skips this check.
 */
async function guardExistingConfig({
  configPath,
  yes,
  force,
  reviewed,
}: {
  configPath: string
  yes: boolean
  force: boolean
  reviewed: boolean
}): Promise<void> {
  if (force || reviewed || !(await exists(configPath))) return
  if (yes)
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `${KUBB_CONFIG_FILENAME} already exists, and --yes does not overwrite it.`,
      help: `Pass --force to overwrite ${KUBB_CONFIG_FILENAME}, or run kubb init without --yes to review the change.`,
    })
  const overwrite = unwrap(await clack.confirm({ message: `${KUBB_CONFIG_FILENAME} exists. Overwrite it?`, initialValue: false }))
  if (!overwrite) cancel('Keeping existing configuration.')
}

export type InitOptions = {
  /**
   * When `true`, skips all interactive prompts and uses the detected or default values.
   */
  yes: boolean
  /**
   * When `true`, overwrites an existing `kubb.config.ts` without asking. Without it, `--yes` stops
   * when the config exists.
   * @default false
   */
  force?: boolean
  /**
   * Input path flag value from `--input`. When provided, skips the input prompt.
   */
  input?: string
  /**
   * Output directory flag value from `--output`. When provided, skips the output prompt.
   */
  output?: string
  /**
   * Comma-separated plugin list from `--plugins`, e.g. `'plugin-ts,zod'`. When provided, skips the plugin selection prompt.
   */
  plugins?: string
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
  if (failed && failed.edit.operation === ConfigEditOperation.ADD_PLUGIN)
    throw new Diagnostics.Error({
      code: Diagnostics.code.configEditFailed,
      severity: 'error',
      message: `Could not add ${failed.edit.plugin} to ${KUBB_CONFIG_FILENAME}: ${failed.reason}`,
      help: `Run kubb init without that plugin, then add it with kubb add.`,
    })
  return source
}

/** Generates from the config at `configPath` without reporters, and returns how many files it wrote. */
async function firstRun(configPath: string): Promise<number> {
  const { configs } = await loadConfigs({ configPath })
  let files = 0
  for (const config of configs) {
    const result = await createKubb(config).generate()
    if (!result.success) {
      const errors = result.diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')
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
function generateCommand({ packageManager, script, watch }: { packageManager: PackageManagerInfo; script: string | undefined; watch: boolean }): string {
  if (script !== 'kubb generate') return `npx kubb generate${watch ? ' --watch' : ''}`
  const { command, args } = resolveCommand(packageManager.agent, 'run', watch ? ['generate', '--watch'] : ['generate'])!
  return [command, ...args].join(' ')
}

/**
 * Runs the Kubb setup wizard: detects the package manager and specs, asks for the spec, plugins, and
 * output folder, shows the config for review, then installs, writes `kubb.config.ts`, adds a
 * `generate` script, and runs the first generation.
 * Pass `yes: true` to skip all prompts and print one line per step.
 */
export async function run({ yes, force = false, input: inputFlag, output: outputFlag, plugins: pluginsFlag, dryRun }: InitOptions): Promise<void> {
  const cwd = process.cwd()
  const configPath = path.join(cwd, KUBB_CONFIG_FILENAME)
  // Flags for all three choices leave nothing to ask or review, as before the review step existed
  const answered = yes || Boolean(inputFlag && outputFlag && pluginsFlag)

  if (!yes) logIntro({ title: isInteractiveRun({ yes, dryRun: dryRun.enabled }) ? undefined : 'Set up Kubb' })

  try {
    // Start the registry fetch now but await it only at the plugin step, so the first prompt never waits on the network
    const registry = fetchRegistryIndex({ registry: registryUrl() }).then((entries) =>
      entries.filter((entry) => entry.kind === 'plugin' && !incompatibility(entry.manifest)),
    )
    registry.catch(() => {})

    await guardExistingConfig({ configPath, yes, force, reviewed: !answered })

    if (!(await exists(path.join(cwd, 'package.json')))) {
      if (!yes) {
        const shouldInit = unwrap(await clack.confirm({ message: 'No package.json found. Would you like to create one?', initialValue: true }))
        if (!shouldInit) cancel()
      }

      const packageManager = await detectPackageManager(cwd)
      await withSpinner({
        message: `Initializing package.json with ${packageManager.name}`,
        promise: initPackageJson(cwd, packageManager),
        done: () => `Created package.json with ${packageManager.name}`,
        failed: 'Could not create package.json',
        plain: yes,
      })
    }

    const packageManager = await detectPackageManager(cwd)
    const specs = await findSpecFiles(cwd)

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
    const plugins = pluginsFlag || yes ? await registry : undefined
    const defaultPlugins = (entries: Array<RegistryEntry>) => initDefaults.plugins.flatMap((id) => findPlugin({ plugins: entries, id }) ?? [])

    const flagPlugins = pluginsFlag && plugins ? parsePluginsFlag({ plugins, value: pluginsFlag }) : undefined

    let choices: Choices = {
      inputPath: inputFlag ?? specs[0] ?? initDefaults.inputPath,
      outputPath: outputFlag ?? initDefaults.outputPath,
      plugins: flagPlugins ?? (plugins ? defaultPlugins(plugins) : []),
    }
    if (yes && !choices.plugins.length) {
      throw new Error('The registry has no default plugin. Pass --plugins to choose one.')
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
      const initial = isUrl === isHttpUrl(current) && !specs.includes(current) ? current : undefined
      return unwrap(
        await clack.text({
          message: isUrl ? 'Spec URL' : 'Spec path',
          placeholder: isUrl ? 'https://example.com/openapi.yaml' : initDefaults.inputPath,
          initialValue: initial,
          defaultValue: isUrl ? undefined : initDefaults.inputPath,
          validate: (value) => {
            if (isUrl && !isHttpUrl(value ?? '')) return 'Enter an http(s) URL'
          },
        }),
      )
    }

    async function askPlugins(previous: Array<RegistryEntry>): Promise<Array<RegistryEntry>> {
      const plugins = await registry
      const current = previous.length ? previous : defaultPlugins(plugins)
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
        logStep(`Review ${KUBB_CONFIG_FILENAME}`)
        logBlock([...config.trimEnd().split('\n'), '', `${styleText('dim', 'Installs')}  ${packages.join(' ')} with ${packageManager.name}`])
        const configExists = await exists(configPath)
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

    // Install `kubb` at the running CLI's version and each plugin at the version the registry pins
    const packagesToInstall = [`${KUBB_PACKAGE_NAME}@${version}`, ...choices.plugins.map((entry) => installSpec(entry.artifact))]
    const packageNames = [KUBB_PACKAGE_NAME, ...choices.plugins.map((entry) => entry.artifact.package)]
    const dry = { message: `install ${packagesToInstall.length} packages with ${packageManager.name}` }
    await (yes
      ? withSpinner({
          message: '',
          promise: dryRun.run(() => installPackages(packagesToInstall, packageManager, cwd), dry),
          done: () => `Installed ${packageNames.join(' ')} with ${packageManager.name}`,
          plain: true,
        })
      : installWithSpinner({
          packages: packagesToInstall,
          names: `${packagesToInstall.length} packages`,
          packageManager,
          cwd,
          install: async (packages, packageManager, cwd, onLine) => void (await dryRun.run(() => installPackages(packages, packageManager, cwd, onLine), dry)),
        }))

    await withSpinner({
      message: `Writing ${KUBB_CONFIG_FILENAME}`,
      promise: dryRun.run(async () => void (await write(configPath, buildConfig(choices))), { message: `write ${KUBB_CONFIG_FILENAME}` }),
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
      reportError(error)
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
    // A canceled prompt is not a failure to report, but a script must not read it as success.
    if (error instanceof InitCanceledError) clack.cancel(error.message)
    else reportError(error)
    process.exitCode = 1
  }
}
