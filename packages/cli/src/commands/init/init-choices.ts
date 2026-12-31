import path from 'node:path'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { ConfigEditOperation, editConfig, generateConfigFile, initDefaults, KUBB_CONFIG_FILENAME, KUBB_PACKAGE_NAME } from '@kubb/core/internal'
import { logBlock, logStep, logWarn } from '@kubb/core/internal/terminal'
import { exists } from '@internals/utils'
import { Diagnostics, type RegistryEntry } from '@kubb/core'
import type { PackageManager } from '../../package-manager/package-manager.ts'
import { toRuntimeSpecs } from '../../package-manager/runtime-dependencies.ts'
import { missingPluginDependencies } from './plugin-selection.ts'
import { isHttpUrl } from './spec-files.ts'

/**
 * Thrown when the user cancels a prompt. `run` catches it and returns with exit code 0.
 */
export class Canceled extends Error {}

export function cancel(message = 'Operation canceled.'): never {
  clack.cancel(message)
  throw new Canceled(message)
}

export function unwrap<T>(value: T): Exclude<T, symbol> {
  if (clack.isCancel(value)) cancel()
  return value as Exclude<T, symbol>
}

export type Choices = {
  inputPath: string
  outputPath: string
  plugins: Array<RegistryEntry>
}

/**
 * The choices a flag already answered. The first review pass skips their questions.
 */
export type ChoiceFlags = {
  inputPath: string | undefined
  outputPath: string | undefined
  plugins: Array<RegistryEntry> | undefined
}

export type PluginSources = {
  /**
   * The plugins preselected when nothing was picked before.
   */
  defaultPlugins: () => Promise<Array<RegistryEntry>>
  /**
   * The registry plugins this CLI version can run.
   */
  supportedPlugins: () => Promise<Array<RegistryEntry>>
}

export type ReviewOptions = PluginSources & {
  cwd: string
  /**
   * Spec files found in the project, offered as the first input options.
   */
  specs: Array<string>
  packageManager: PackageManager
  flags: ChoiceFlags
  /**
   * The choices before any question, used as the defaults of the first pass.
   */
  initial: Choices
  /**
   * The runtime libraries the project lacks for `plugins`.
   */
  runtimeOf: (plugins: Array<RegistryEntry>) => Map<string, string>
}

export type ReviewedChoices = {
  choices: Choices
  /**
   * The runtime libraries of the reviewed choices, so their warnings print once per review.
   */
  runtime: Map<string, string>
}

/** The full `kubb.config.ts` for `choices`, with each plugin added the way `kubb add` adds it. */
export function buildConfig({ inputPath, outputPath, plugins }: Choices): string {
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

/** Asks where the spec comes from: a found spec, a URL, or another file. Without found specs, the kind follows `current`. */
async function askInputKind({ specs, current }: { specs: Array<string>; current: string }): Promise<string> {
  const fallback = isHttpUrl(current) ? 'url' : 'file'
  if (!specs.length) return fallback
  return unwrap(
    await clack.select({
      message: 'Which spec should Kubb read?',
      options: [
        ...specs.map((spec) => ({ value: spec, label: spec, hint: 'found in this repo' })),
        { value: 'url', label: 'A URL' },
        { value: 'file', label: 'Another file' },
      ],
      initialValue: specs.includes(current) ? current : fallback,
    }),
  )
}

async function askInput({ specs, current }: { specs: Array<string>; current: string }): Promise<string> {
  const choice = await askInputKind({ specs, current })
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

async function askPlugins({ previous, defaultPlugins, supportedPlugins }: PluginSources & { previous: Array<RegistryEntry> }): Promise<Array<RegistryEntry>> {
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

/** Asks the three questions in order, with `current` as the defaults. `flags` holds the answers to skip. */
async function askChoices({ current, flags, options }: { current: Choices; flags: Partial<ChoiceFlags>; options: ReviewOptions }): Promise<Choices> {
  const { specs, defaultPlugins, supportedPlugins } = options
  return {
    inputPath: flags.inputPath ? flags.inputPath : await askInput({ specs, current: current.inputPath }),
    plugins: flags.plugins ? flags.plugins : await askPlugins({ previous: current.plugins, defaultPlugins, supportedPlugins }),
    outputPath: flags.outputPath
      ? flags.outputPath
      : unwrap(await clack.text({ message: 'Output folder', placeholder: current.outputPath, defaultValue: current.outputPath })),
  }
}

/**
 * Prints the config and what gets installed for `choices`, then asks to create it. Returns the runtime
 * libraries of the choices, or `undefined` for "Change a choice".
 */
async function confirmConfig({ choices, options }: { choices: Choices; options: ReviewOptions }): Promise<Map<string, string> | undefined> {
  const { cwd, packageManager } = options
  const config = buildConfig(choices)
  const packages = [KUBB_PACKAGE_NAME, ...choices.plugins.map((entry) => entry.artifact.package)]
  const runtime = options.runtimeOf(choices.plugins)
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
  return confirmed ? runtime : undefined
}

/**
 * Asks for the spec, the plugins, and the output folder, shows the config for review, and repeats
 * until the user confirms it. Throws `Canceled` when the user cancels a prompt.
 */
export async function reviewChoices(options: ReviewOptions): Promise<ReviewedChoices> {
  let choices = options.initial
  // The first pass skips the questions a flag answered; "Change a choice" asks them all again.
  let flags: Partial<ChoiceFlags> = options.flags
  while (true) {
    choices = await askChoices({ current: choices, flags, options })
    flags = {}
    const missing = missingPluginDependencies(choices.plugins.map((entry) => entry.manifest))
    if (missing.length) {
      logWarn(`${missing.join('\n')}\nAdd the missing plugins.`)
      continue
    }
    const runtime = await confirmConfig({ choices, options })
    if (runtime) return { choices, runtime }
  }
}
