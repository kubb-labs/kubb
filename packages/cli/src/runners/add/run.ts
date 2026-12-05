import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import {
  BUNDLED_PACKAGES,
  ConfigEditOperation,
  extensionKinds,
  editConfig,
  editConfigFile,
  findConfigFile,
  readImports,
  RUNTIME_LIBRARIES_MISSING,
} from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, readInstalledPackages } from '@kubb/core'
import type { ExtensionManifest, InstalledPackage, RegistryDetail, RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep, logWarn } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import {
  byShortId,
  closestIds,
  extensionFilter,
  extensionOption,
  fetchRegistryIndex,
  inDependencyOrder,
  incompatibility,
  installSpec,
  registryUrl,
  summarize,
  toRegistryId,
  toShortId,
} from '../../utils/registry.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { detectPackageManager } from '../init/utils.ts'
import { installWithSpinner } from '../installWithSpinner.ts'
import { installRuntimeDependencies, missingRuntimeDependencies, toRuntimeSpecs } from '../runtimeDependencies.ts'

export type AddOptions = {
  /**
   * Registry ids, each `owner/slug` or a bare `slug` for an official extension. Picked from a list when empty.
   */
  ids: Array<string>
  configPath?: string
  yes: boolean
  install: boolean
  dryRun?: boolean
}

type ConfigTarget = Pick<RegistryDetail, 'artifact' | 'manifest'>

type Project = {
  installed: Array<InstalledPackage>
  configSource: string | undefined
}

/**
 * How one id ended, when the ids after it need to know: `canceled` stops the run, and a dry run hands on the config
 * source it planned, since it wrote nothing.
 */
type AddResult = 'canceled' | { plannedSource: string } | undefined

type AddExtensionOptions = Project & {
  id: string
  /**
   * The id as it was typed, for the message when the registry does not list it.
   */
  input: string
  entries: Array<RegistryEntry>
  foundConfig: string | undefined
  cwd: string
  yes: boolean
  install: boolean
  dryRun: boolean
  summary: ReturnType<typeof createSummary>
}

/** The import and the `defineConfig` property to merge into `kubb.config.ts` by hand. */
function toSnippet({ artifact, manifest }: ConfigTarget): string {
  const call = `${manifest.export}()`
  const property: Record<ExtensionManifest['kind'], string> = {
    plugin: `plugins: [..., ${call}],`,
    adapter: `adapter: ${call},`,
    parser: `parsers: [..., ${call}],`,
  }
  return [`import { ${manifest.export} } from '${artifact.package}'`, '', property[manifest.kind]].join('\n')
}

/** The `add-plugin` edits for `details`, and the manifests the edits read their export names from. */
function toConfigEdits(details: Array<ConfigTarget>) {
  return {
    edits: details.map(({ artifact, manifest }) => ({
      operation: ConfigEditOperation.ADD_PLUGIN,
      ...(manifest.kind === extensionKinds.parser ? { kind: extensionKinds.parser } : {}),
      plugin: artifact.package,
    })),
    extensions: new Map(details.map(({ artifact, manifest }) => [artifact.package, { package: artifact.package, version: artifact.version, manifest }])),
  }
}

/** The lines adding `details` would put in the config `source`, trimmed, or why it could not add them. */
function previewConfig({ details, source }: { details: Array<ConfigTarget>; source: string }): { lines: Array<string>; source: string } | { reason: string } {
  const result = editConfig({ source, ...toConfigEdits(details) })
  const failed = result.outcomes.find((outcome) => !outcome.applied)
  if (failed) return { reason: failed.reason ?? 'the config file was not changed' }
  const remaining = source.split('\n')
  const lines = result.source.split('\n').filter((line) => {
    const index = remaining.indexOf(line)
    if (index !== -1) remaining.splice(index, 1)
    return index === -1
  })
  return { lines: lines.map((line) => line.trim()), source: result.source }
}

async function readProject({ cwd, configFile }: { cwd: string; configFile: string | undefined }): Promise<Project> {
  const [installed, configSource] = await Promise.all([readInstalledPackages({ root: cwd }), configFile ? read(configFile).catch(() => undefined) : undefined])

  return { installed, configSource }
}

/**
 * The ids picked from the registry extensions the project has not installed, less the ones that ship with `kubb`.
 * Empty when there is nothing to add,
 * nothing is picked, or the prompt is canceled, after a summary that says which.
 */
async function pickExtensions({
  entries,
  installed,
  registry,
  summary,
}: {
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  registry: string
  summary: ReturnType<typeof createSummary>
}): Promise<Array<string>> {
  if (!entries.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.registryFailed,
      severity: 'error',
      message: `The registry at ${registry} lists no extensions.`,
      help: 'Check that `KUBB_REGISTRY` points at a Kubb registry, or unset it to use https://kubb.dev/registry.',
    })

  // The extensions that ship with `kubb` count as installed, as `kubb list` and Kubb Studio count them.
  const packages = new Set([...installed.map((item) => item.package), ...BUNDLED_PACKAGES])
  const addable = entries.filter((entry) => !packages.has(entry.artifact.package)).toSorted(byShortId)
  if (!addable.length) {
    summary('No extensions to add', 'success', ['  Every extension the registry lists is installed.'])

    return []
  }

  const ids = await clack.autocompleteMultiselect({
    message: `Pick the extensions to add · ${entries.length} in the registry`,
    options: addable.map((entry) => extensionOption({ id: entry.id, text: summarize(entry.manifest.description) })),
    filter: extensionFilter(addable),
  })
  if (clack.isCancel(ids) || !ids.length) {
    summary('Add canceled', 'canceled', ['  No changes made'])

    return []
  }

  return ids
}

/** Asks whether to also add the required plugins the config lacks. `--yes` adds them. */
async function confirmDependencies({
  entry,
  missing,
  yes,
}: {
  entry: RegistryEntry
  missing: Array<RegistryEntry>
  yes: boolean
}): Promise<boolean | undefined> {
  if (!missing.length || yes) return true
  const names = missing.map((dependency) => dependency.manifest.name).join(', ')
  const answer = await clack.select({
    message: `${entry.manifest.name} needs ${names}. Add ${names} as well?`,
    options: [
      { value: true, label: `Yes, add ${missing.length === 1 ? 'both' : 'all'}`, hint: 'recommended' },
      { value: false, label: `Only ${entry.manifest.name}`, hint: 'generate fails until you add it' },
    ],
    initialValue: true,
  })
  return clack.isCancel(answer) ? undefined : answer
}

/** The title of the closing summary: the first problem the user has to act on, or how far `kubb add` got. */
function summaryTitle({
  kind,
  adapter,
  manual,
  dependenciesMissing,
  runtimeFailed,
  configured,
  install,
}: {
  kind: string
  adapter: boolean
  manual: boolean
  dependenciesMissing: boolean
  runtimeFailed: boolean
  configured: boolean
  install: boolean
}): string {
  // An adapter is always added by hand, so its title still has to name runtime libraries that failed to install.
  if (manual && adapter && runtimeFailed) return `${kind} needs configuration; ${RUNTIME_LIBRARIES_MISSING}`
  if (manual) return `${kind} needs configuration`
  if (dependenciesMissing) return 'Plugin configured; dependencies missing'
  if (runtimeFailed) return `${kind} configured; ${RUNTIME_LIBRARIES_MISSING}`
  if (!configured) return `${kind} already configured`

  return install ? `${kind} ready` : `${kind} configured`
}

/**
 * Adds one extension: its preview, the question about the plugins it needs, the confirmation, the
 * install, the config edit, and its own summary. A failure sets the exit code and ends only this id.
 * Ctrl+C or Esc at a question returns `canceled`, and a plain no skips only this id.
 */
async function addExtension({
  id,
  input,
  entries,
  installed,
  configSource,
  foundConfig,
  cwd,
  yes,
  install,
  dryRun,
  summary,
}: AddExtensionOptions): Promise<AddResult> {
  const installedPackages: Array<string> = []
  const configured: Array<RegistryEntry> = []

  try {
    const versions = new Map(installed.map((item) => [item.package, item.version]))
    const entry = entries.find((candidate) => candidate.id === id)
    if (!entry) {
      const suggestions = closestIds({ input: id, ids: entries.map((entry) => entry.id) }).map(toShortId)
      summary(`No extension named ${input}`, 'failed', [...suggestions.map((suggestion) => `  kubb add ${suggestion}`), '  Browse all  kubb.dev/extensions'])
      process.exitCode = 1
      return
    }
    const { artifact, manifest } = entry
    const kind = pascalCase(manifest.kind)

    const problem = incompatibility(manifest)
    if (problem)
      throw new Diagnostics.Error({
        code: Diagnostics.code.incompatibleExtension,
        severity: 'error',
        message: problem,
        help: 'Upgrade Kubb or Node.js to a version the extension supports.',
      })

    const configFile = manifest.kind === extensionKinds.adapter ? undefined : foundConfig
    if (manifest.kind !== extensionKinds.adapter && !configFile)
      throw new Diagnostics.Error({
        code: Diagnostics.code.configNotFound,
        severity: 'error',
        message: 'No kubb.config.ts found. Run `kubb init` first, or pass --config.',
        help: 'Run `kubb init` to create a config, or pass its path with `--config`.',
      })
    const configName = configFile ? path.relative(cwd, configFile) || configFile : undefined

    const byName = new Map(entries.map((candidate) => [candidate.manifest.name, candidate]))
    const inConfig = (name: string) => {
      const dependency = byName.get(name)
      return dependency ? !!configSource?.includes(`${dependency.manifest.export}(`) : installed.some((item) => item.manifest?.name === name)
    }
    const dependencies = manifest.dependencies ?? []
    const missing = configFile ? dependencies.filter((name) => !inConfig(name)).flatMap((name) => byName.get(name) ?? []) : []
    // A dry run asks nothing and previews the recommended answer.
    const withDependencies = await confirmDependencies({ entry, missing, yes: yes || dryRun })
    if (withDependencies === undefined) {
      summary('Add canceled', 'canceled', [`  ${kind}  ${manifest.name}`, '  No changes made'])

      return 'canceled'
    }
    const targets = [...(withDependencies ? missing : []), entry]

    const dependencyStatus = (name: string) => {
      if (inConfig(name)) return `${name} ${styleText('green', '✓ installed')}`
      return targets.some((target) => target.manifest.name === name) ? `${name} ${styleText('cyan', '+ adding')}` : `${name} ${styleText('yellow', 'missing')}`
    }
    const preview = configFile && configSource !== undefined ? previewConfig({ details: targets, source: configSource }) : undefined
    // The default parsers written next to a new parser come with `kubb`. A strict node_modules layout
    // only lets the config import direct dependencies, so they are installed at the project's `kubb` version.
    // A preview with lines parsed both sources, so both import lists are known here.
    const importsOf = (source: string) => {
      const result = readImports(source)
      return 'imports' in result ? result.imports : []
    }
    const before = importsOf(configSource ?? '')
    const added = preview && 'lines' in preview ? importsOf(preview.source).filter((name) => !before.includes(name)) : []
    const bundled = BUNDLED_PACKAGES.filter(
      (name) => added.includes(name) && !versions.has(name) && !targets.some((target) => target.artifact.package === name),
    )
    const kubbVersion = versions.get('kubb')
    const specs = [
      ...targets.filter((target) => target === entry || !versions.has(target.artifact.package)).map((target) => installSpec(target.artifact)),
      ...bundled.map((name) => (kubbVersion ? `${name}@${kubbVersion}` : name)),
    ]
    const runtime = missingRuntimeDependencies({ targets, versions, installing: [...targets.map((target) => target.artifact.package), ...bundled] })
    const runtimeSpecs = toRuntimeSpecs(runtime)
    logStep(`${kind} ${styleText('cyan', manifest.name)} v${artifact.version} · ${summarize(manifest.description)}`)
    logBlock([
      ...(dependencies.length ? [`Needs     ${dependencies.map(dependencyStatus).join('  ')}`] : []),
      install ? `Installs  ${specs.join('  ')}` : 'Installs  nothing (--no-install)',
      ...(install && runtimeSpecs.length ? [`Runtime   ${runtimeSpecs.join('  ')}`] : []),
      ...(configName ? [`Config    ${configName}`] : [`Config    prints the ${manifest.kind} snippet to add`]),
      ...(preview && 'lines' in preview ? preview.lines.map((line) => styleText('green', `  + ${line}`)) : []),
      ...(preview && 'reason' in preview ? [styleText('yellow', `  cannot edit it: ${preview.reason}`)] : []),
    ])

    if (dryRun) {
      // The real run installs first and only then fails on the edit, so the dry run has to say it.
      if (configFile && configSource === undefined) {
        process.exitCode = 1
        summary(`${kind} not added`, 'failed', [`Could not read ${configName}. Check the path passed with --config.`])
        return
      }
      if (!configName) logBlock(['Add the import to your Kubb config and merge the property into its defineConfig call:', '', ...targets.map(toSnippet)])
      summary(`${kind} not added`, 'planned', ['Dry run: nothing was installed or written. Run the same command without --dry-run to add it.'])

      return preview && 'lines' in preview ? { plannedSource: preview.source } : undefined
    }

    const confirmed = yes || (await clack.confirm({ message: 'Add it?', initialValue: true }))
    if (clack.isCancel(confirmed) || !confirmed) {
      summary('Add canceled', 'canceled', [`  ${kind}  ${manifest.name}`, '  No changes made'])

      return clack.isCancel(confirmed) ? 'canceled' : undefined
    }

    const packageManager = await detectPackageManager(cwd)
    const packages = () => (install ? `${installedPackages.length} installed with ${packageManager.name}` : 'installation skipped (--no-install)')
    if (install) {
      const names = [...targets.filter((target) => specs.includes(installSpec(target.artifact))).map((target) => target.artifact.package), ...bundled]
      await installWithSpinner({ packages: specs, names: names.join(', '), packageManager, cwd })
      installedPackages.push(...names)
    }
    const runtimeFailed = install && !(await installRuntimeDependencies({ runtime, packageManager, cwd }))
    if (install && !runtimeFailed) installedPackages.push(...runtime.keys())

    const unconfigured: Array<RegistryEntry> = configFile ? [] : [entry]
    if (configFile) {
      for (const target of targets) {
        try {
          const { outcomes, changed } = await editConfigFile({ filePath: configFile, ...toConfigEdits([target]) })
          if (!outcomes[0]?.applied) throw new Error(outcomes[0]?.reason ?? 'the config file was not changed')
          if (changed) configured.push(target)
          logStep(`${target.manifest.export}() configured in ${configName}`)
        } catch (error) {
          logWarn(`Could not edit ${configName}: ${getErrorMessage(error)}`)
          unconfigured.push(target)
        }
      }
    }

    const manual = unconfigured.length > 0
    // A plugin or parser the command could not write into the config is a failure a caller can act on; an adapter never gets written.
    if (manual && manifest.kind !== extensionKinds.adapter) process.exitCode = 1
    if (manual)
      logBlock([
        'Add the import to your Kubb config and merge the property into its defineConfig call:',
        '',
        ...unconfigured.map((target) => toSnippet(target)),
      ])
    const dependenciesMissing = !withDependencies && missing.length > 0
    const adapter = manifest.kind === extensionKinds.adapter
    const title = summaryTitle({ kind, adapter, manual, dependenciesMissing, runtimeFailed, configured: configured.length > 0, install })
    summary(title, manual || dependenciesMissing || runtimeFailed ? 'warning' : 'success', [
      `  Packages  ${packages()}`,
      ...configured.map((target) => styleText('green', `  + ${target.manifest.export}()`)),
      '',
      ...(!install ? [`Install ${specs.join(' ')} to use it.`] : []),
      ...((!install || runtimeFailed) && runtimeSpecs.length ? [`Add ${runtimeSpecs.join(' ')} to your app's dependencies.`] : []),
      ...(dependenciesMissing ? [`Missing plugins  ${missing.map((target) => target.manifest.name).join(', ')}`] : []),
      manual ? 'Add the snippet above, then run kubb generate.' : 'Next     kubb generate',
      `Options  kubb.dev/extensions/${entry.id}`,
    ])
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Add failed', 'failed', installedPackages.length ? [`  Packages  ${installedPackages.join(', ')} installed`] : ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}

/**
 * Installs extensions from the Kubb registry at their reviewed version and, for a plugin or a parser,
 * adds each to `kubb.config.ts`, offering to add the plugins it needs as well. An adapter is never
 * written: the command prints the snippet to swap it in by hand. Without ids, asks which ones from the
 * extensions the project has not installed. Runs the ids one after the other, each after the plugins it
 * needs, with its own preview, confirmation, and summary, and keeps a failed id's exit code. Ctrl+C or
 * Esc at a question stops the run. Refuses an extension when the running Kubb or Node.js version is
 * outside its compatibility. After the extensions, installs the `runtimeDependencies` the project lacks
 * as regular dependencies. When that install fails, it warns, still edits the config, and sets exit
 * code 1. With `dryRun`, stops after each preview: installs nothing and leaves the config as it is.
 */
export async function run({ ids, configPath, yes, install, dryRun = false }: AddOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Add ')) })

  try {
    const registry = registryUrl()
    // The list to pick from needs a person at a terminal.
    if (!ids.length && !isInteractiveRun({ yes }))
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: 'Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.',
        help: 'Run `kubb add plugin-zod --yes`, or run `kubb add` in a terminal to pick from a list.',
      })
    // Every id is checked before the first one is added, and an id named twice runs once.
    const named = new Map(ids.map((input) => [toRegistryId(input), input]))
    const foundConfig = configPath ? path.resolve(configPath) : findConfigFile(cwd)
    const [entries, project] = await withSpinner({
      message: 'Reading the registry',
      promise: Promise.all([fetchRegistryIndex({ registry }), readProject({ cwd, configFile: foundConfig })]),
    })

    const picked = named.size ? [...named.keys()] : await pickExtensions({ entries, installed: project.installed, registry, summary })
    let current: Project | undefined = project
    for (const [index, id] of inDependencyOrder({ ids: picked, entries }).entries()) {
      // The summary of the id before closed its block, so each later id opens one of its own.
      if (index > 0) logIntro({ title: toShortId(id) })
      const idSummary = index === 0 ? summary : createSummary(process.hrtime())
      current ??= await readProject({ cwd, configFile: foundConfig })
      const result = await addExtension({ id, input: named.get(id) ?? id, entries, ...current, foundConfig, cwd, yes, install, dryRun, summary: idSummary })
      if (result === 'canceled') return
      // A real run changed the files, so the next id reads them again. A dry run wrote nothing, so the next id previews from the config this one planned.
      current = dryRun ? { ...current, configSource: result?.plannedSource ?? current.configSource } : undefined
    }
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Add failed', 'failed', ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}
