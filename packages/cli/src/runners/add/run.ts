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
import { createSummary, openBlock } from '../../ui/summary.ts'
import type { Summary } from '../../ui/summary.ts'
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
import type { PackageManagerInfo } from '../init/utils.ts'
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

type ConfigPreview = { lines: Array<string>; source: string } | { reason: string }

type Project = {
  installed: Array<InstalledPackage>
  configSource: string | undefined
}

/**
 * How one id ended, when the ids after it need to know: `canceled` stops the run, and a dry run hands on the config
 * source it planned, since it wrote nothing.
 */
type AddResult = 'canceled' | { plannedSource: string } | undefined

type AddExtensionOptions = {
  id: string
  /**
   * The id as it was typed, for the message when the registry does not list it.
   */
  input: string
  entries: Array<RegistryEntry>
  /**
   * The project as the id before left it in a dry run, or `undefined` to read it again.
   */
  project: Project | undefined
  foundConfig: string | undefined
  cwd: string
  yes: boolean
  install: boolean
  dryRun: boolean
  summary: Summary
  /**
   * The ids the user declined in this run, by answering no or by adding a plugin without them.
   */
  declined: Set<string>
}

type AddEntryOptions = Omit<AddExtensionOptions, 'id' | 'input' | 'project'> &
  Project & {
    entry: RegistryEntry
    installedPackages: Array<string>
  }

type Dependencies = {
  names: Array<string>
  /**
   * The ones the config already has.
   */
  present: Array<string>
  missing: Array<RegistryEntry>
}

/** What adding `entry` installs and writes, worked out before the preview. */
type AddPlan = {
  entry: RegistryEntry
  kind: string
  configFile: string | undefined
  configName: string | undefined
  targets: Array<RegistryEntry>
  /**
   * The plugins `entry` needs that the user chose not to add.
   */
  skipped: Array<RegistryEntry>
  preview: ConfigPreview | undefined
  bundled: Array<string>
  specs: Array<string>
  runtime: Map<string, string>
  runtimeSpecs: Array<string>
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

function logSnippets(targets: Array<ConfigTarget>): void {
  logBlock(['Add the import to your Kubb config and merge the property into its defineConfig call:', '', ...targets.map(toSnippet)])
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
function previewConfig({ details, source }: { details: Array<ConfigTarget>; source: string }): ConfigPreview {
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

function previewLines(preview: ConfigPreview | undefined): Array<string> {
  if (!preview) return []
  if ('reason' in preview) return [styleText('yellow', `  cannot edit it: ${preview.reason}`)]

  return preview.lines.map((line) => styleText('green', `  + ${line}`))
}

function importsOf(source: string): Array<string> {
  const result = readImports(source)

  return 'imports' in result ? result.imports : []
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
  summary: Summary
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
    message: `Pick the extensions to add · ${addable.length} not installed`,
    options: addable.map((entry) => extensionOption({ id: entry.id, text: summarize(entry.manifest.description) })),
    filter: extensionFilter(addable),
  })
  if (clack.isCancel(ids) || !ids.length) {
    summary('Add canceled', 'canceled', ['  No changes made'])

    return []
  }

  return ids
}

/**
 * The config to add the extension to, and none for an adapter. Refuses an extension outside the running Kubb or
 * Node.js version, and a plugin or parser without a config.
 */
function configFileFor({ manifest, foundConfig }: { manifest: ExtensionManifest; foundConfig: string | undefined }): string | undefined {
  const problem = incompatibility(manifest)
  if (problem)
    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleExtension,
      severity: 'error',
      message: problem,
      help: 'Upgrade Kubb or Node.js to a version the extension supports.',
    })
  if (manifest.kind === extensionKinds.adapter) return undefined
  if (!foundConfig)
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: 'No kubb.config.ts found. Run `kubb init` first, or pass --config.',
      help: 'Run `kubb init` to create a config, or pass its path with `--config`.',
    })

  return foundConfig
}

function readDependencies({
  manifest,
  entries,
  installed,
  configSource,
  configFile,
}: {
  manifest: ExtensionManifest
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  configSource: string | undefined
  configFile: string | undefined
}): Dependencies {
  const byName = new Map(entries.map((candidate) => [candidate.manifest.name, candidate]))
  const inConfig = (name: string) => {
    const dependency = byName.get(name)

    return dependency ? !!configSource?.includes(`${dependency.manifest.export}(`) : installed.some((item) => item.manifest?.name === name)
  }
  const names = manifest.dependencies ?? []
  const present = names.filter(inConfig)
  const missing = configFile ? names.filter((name) => !present.includes(name)).flatMap((name) => byName.get(name) ?? []) : []

  return { names, present, missing }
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

/**
 * The packages that ship with `kubb` and that the edit adds imports of, such as the default parsers written next to a
 * new parser. A strict node_modules layout only lets the config import direct dependencies, so they are installed at
 * the project's `kubb` version. A preview with lines parsed both sources, so both import lists are known here.
 */
function bundledImports({
  configSource,
  preview,
  versions,
  targets,
}: {
  configSource: string | undefined
  preview: ConfigPreview | undefined
  versions: Map<string, string | undefined>
  targets: Array<RegistryEntry>
}): Array<string> {
  const before = importsOf(configSource ?? '')
  const added = preview && 'lines' in preview ? importsOf(preview.source).filter((name) => !before.includes(name)) : []

  return BUNDLED_PACKAGES.filter((name) => added.includes(name) && !versions.has(name) && !targets.some((target) => target.artifact.package === name))
}

function planAdd({
  entry,
  kind,
  adding,
  skipped,
  configFile,
  configSource,
  installed,
  cwd,
}: {
  entry: RegistryEntry
  kind: string
  adding: Array<RegistryEntry>
  skipped: Array<RegistryEntry>
  configFile: string | undefined
  configSource: string | undefined
  installed: Array<InstalledPackage>
  cwd: string
}): AddPlan {
  const targets = [...adding, entry]
  const preview = configFile && configSource !== undefined ? previewConfig({ details: targets, source: configSource }) : undefined
  const versions = new Map(installed.map((item) => [item.package, item.version]))
  const bundled = bundledImports({ configSource, preview, versions, targets })
  const kubbVersion = versions.get('kubb')
  const specs = [
    ...targets.filter((target) => target === entry || !versions.has(target.artifact.package)).map((target) => installSpec(target.artifact)),
    ...bundled.map((name) => (kubbVersion ? `${name}@${kubbVersion}` : name)),
  ]
  const runtime = missingRuntimeDependencies({ targets, versions, installing: [...targets.map((target) => target.artifact.package), ...bundled] })

  return {
    entry,
    kind,
    configFile,
    configName: configFile ? path.relative(cwd, configFile) || configFile : undefined,
    targets,
    skipped,
    preview,
    bundled,
    specs,
    runtime,
    runtimeSpecs: toRuntimeSpecs(runtime),
  }
}

function dependencyStatus({ name, present, targets }: { name: string; present: Array<string>; targets: Array<RegistryEntry> }): string {
  if (present.includes(name)) return `${name} ${styleText('green', '✓ installed')}`

  return targets.some((target) => target.manifest.name === name) ? `${name} ${styleText('cyan', '+ adding')}` : `${name} ${styleText('yellow', 'missing')}`
}

function logPlan({ plan, dependencies, install }: { plan: AddPlan; dependencies: Dependencies; install: boolean }): void {
  const { entry, kind, configName, targets, preview, specs, runtimeSpecs } = plan
  const { artifact, manifest } = entry
  const status = (name: string) => dependencyStatus({ name, present: dependencies.present, targets })
  logStep(`${kind} ${styleText('cyan', manifest.name)} v${artifact.version} · ${summarize(manifest.description)}`)
  logBlock([
    ...(dependencies.names.length ? [`Needs     ${dependencies.names.map(status).join('  ')}`] : []),
    install ? `Installs  ${specs.join('  ')}` : 'Installs  nothing (--no-install)',
    ...(install && runtimeSpecs.length ? [`Runtime   ${runtimeSpecs.join('  ')}`] : []),
    ...(configName ? [`Config    ${configName}`] : [`Config    prints the ${manifest.kind} snippet to add`]),
    ...previewLines(preview),
  ])
}

function finishDryRun({ plan, configSource, summary }: { plan: AddPlan; configSource: string | undefined; summary: Summary }): AddResult {
  const { kind, configFile, configName, targets, preview } = plan
  // The real run installs first and only then fails on the edit, so the dry run has to say it.
  if (configFile && configSource === undefined) {
    process.exitCode = 1
    summary(`${kind} not added`, 'failed', [`Could not read ${configName}. Check the path passed with --config.`])

    return
  }
  if (!configName) logSnippets(targets)
  summary(`${kind} not added`, 'planned', ['Dry run: nothing was installed or written. Run the same command without --dry-run to add it.'])

  return preview && 'lines' in preview ? { plannedSource: preview.source } : undefined
}

/**
 * Installs the extensions, then the runtime libraries they need, and adds each package it installed to
 * `installedPackages`. Returns whether the runtime libraries failed to install.
 */
async function installTargets({
  plan,
  install,
  packageManager,
  cwd,
  installedPackages,
}: {
  plan: AddPlan
  install: boolean
  packageManager: PackageManagerInfo
  cwd: string
  installedPackages: Array<string>
}): Promise<boolean> {
  if (!install) return false
  const { targets, specs, bundled, runtime } = plan
  const names = [...targets.filter((target) => specs.includes(installSpec(target.artifact))).map((target) => target.artifact.package), ...bundled]
  await installWithSpinner({ packages: specs, names: names.join(', '), packageManager, cwd })
  installedPackages.push(...names)
  const runtimeFailed = !(await installRuntimeDependencies({ runtime, packageManager, cwd }))
  if (!runtimeFailed) installedPackages.push(...runtime.keys())

  return runtimeFailed
}

/** Adds `target` to the config file, and returns whether the file changed. Throws when the edit does not apply. */
async function editTarget({ target, configFile, configName }: { target: RegistryEntry; configFile: string; configName: string | undefined }): Promise<boolean> {
  const { outcomes, changed } = await editConfigFile({ filePath: configFile, ...toConfigEdits([target]) })
  if (!outcomes[0]?.applied) throw new Error(outcomes[0]?.reason ?? 'the config file was not changed')
  logStep(`${target.manifest.export}() configured in ${configName}`)

  return changed
}

/** The targets the config edit changed, and the ones to add by hand. An adapter is always added by hand. */
async function writeConfig({
  entry,
  targets,
  configFile,
  configName,
}: AddPlan): Promise<{ configured: Array<RegistryEntry>; unconfigured: Array<RegistryEntry> }> {
  if (!configFile) return { configured: [], unconfigured: [entry] }
  const configured: Array<RegistryEntry> = []
  const unconfigured: Array<RegistryEntry> = []
  for (const target of targets) {
    try {
      if (await editTarget({ target, configFile, configName })) configured.push(target)
    } catch (error) {
      logWarn(`Could not edit ${configName}: ${getErrorMessage(error)}`)
      unconfigured.push(target)
    }
  }

  return { configured, unconfigured }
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

/** What the user still has to do after `kubb add`. */
function nextSteps({ plan, install, runtimeFailed, manual }: { plan: AddPlan; install: boolean; runtimeFailed: boolean; manual: boolean }): Array<string> {
  const { specs, runtimeSpecs, skipped } = plan

  return [
    ...(!install ? [`Install ${specs.join(' ')} to use it.`] : []),
    ...((!install || runtimeFailed) && runtimeSpecs.length ? [`Add ${runtimeSpecs.join(' ')} to your app's dependencies.`] : []),
    ...(skipped.length ? [`Missing plugins  ${skipped.map((target) => target.manifest.name).join(', ')}`] : []),
    manual ? 'Add the snippet above, then run kubb generate.' : 'Next     kubb generate',
  ]
}

function reportAdded({
  plan,
  configured,
  unconfigured,
  runtimeFailed,
  install,
  packages,
  summary,
}: {
  plan: AddPlan
  configured: Array<RegistryEntry>
  unconfigured: Array<RegistryEntry>
  runtimeFailed: boolean
  install: boolean
  packages: string
  summary: Summary
}): void {
  const { entry, kind, skipped } = plan
  const manual = unconfigured.length > 0
  const adapter = entry.manifest.kind === extensionKinds.adapter
  // A plugin or parser the command could not write into the config is a failure a caller can act on; an adapter never gets written.
  if (manual && !adapter) process.exitCode = 1
  if (manual) logSnippets(unconfigured)
  const dependenciesMissing = skipped.length > 0
  const title = summaryTitle({ kind, adapter, manual, dependenciesMissing, runtimeFailed, configured: configured.length > 0, install })
  summary(title, manual || dependenciesMissing || runtimeFailed ? 'warning' : 'success', [
    `  Packages  ${packages}`,
    ...configured.map((target) => styleText('green', `  + ${target.manifest.export}()`)),
    '',
    ...nextSteps({ plan, install, runtimeFailed, manual }),
    `Options  kubb.dev/extensions/${entry.id}`,
  ])
}

/** Asks `Add it?`, then installs the packages, writes the config, and prints the closing summary. */
async function applyAdd({
  plan,
  cwd,
  yes,
  install,
  summary,
  installedPackages,
  declined,
}: {
  plan: AddPlan
  cwd: string
  yes: boolean
  install: boolean
  summary: Summary
  installedPackages: Array<string>
  declined: Set<string>
}): Promise<AddResult> {
  const { entry, kind } = plan
  const confirmed = yes || (await clack.confirm({ message: 'Add it?', initialValue: true }))
  if (clack.isCancel(confirmed) || !confirmed) {
    summary('Add canceled', 'canceled', [`  ${kind}  ${entry.manifest.name}`, '  No changes made'])
    declined.add(entry.id)

    return clack.isCancel(confirmed) ? 'canceled' : undefined
  }

  const packageManager = await detectPackageManager(cwd)
  const runtimeFailed = await installTargets({ plan, install, packageManager, cwd, installedPackages })
  const { configured, unconfigured } = await writeConfig(plan)
  const packages = install ? `${installedPackages.length} installed with ${packageManager.name}` : 'installation skipped (--no-install)'
  reportAdded({ plan, configured, unconfigured, runtimeFailed, install, packages, summary })
}

async function addEntry({
  entry,
  entries,
  installed,
  configSource,
  foundConfig,
  cwd,
  yes,
  install,
  dryRun,
  summary,
  installedPackages,
  declined,
}: AddEntryOptions): Promise<AddResult> {
  const kind = pascalCase(entry.manifest.kind)
  const configFile = configFileFor({ manifest: entry.manifest, foundConfig })
  const dependencies = readDependencies({ manifest: entry.manifest, entries, installed, configSource, configFile })
  // A plugin declined earlier in this run is not asked about again.
  const asked = dependencies.missing.filter((dependency) => !declined.has(dependency.id))
  // A dry run asks nothing and previews the recommended answer.
  const withDependencies = await confirmDependencies({ entry, missing: asked, yes: yes || dryRun })
  if (withDependencies === undefined) {
    summary('Add canceled', 'canceled', [`  ${kind}  ${entry.manifest.name}`, '  No changes made'])

    return 'canceled'
  }

  const adding = withDependencies ? asked : []
  const skipped = dependencies.missing.filter((dependency) => !adding.includes(dependency))
  for (const dependency of skipped) declined.add(dependency.id)
  const plan = planAdd({ entry, kind, adding, skipped, configFile, configSource, installed, cwd })
  logPlan({ plan, dependencies, install })
  if (dryRun) return finishDryRun({ plan, configSource, summary })

  return applyAdd({ plan, cwd, yes, install, summary, installedPackages, declined })
}

/**
 * Adds one extension: its preview, the question about the plugins it needs, the confirmation, the
 * install, the config edit, and its own summary. A failure sets the exit code and ends only this id.
 * Ctrl+C or Esc at a question returns `canceled`, and a plain no skips this id and adds it to `declined`.
 */
async function addExtension({ id, input, entries, project, summary, ...options }: AddExtensionOptions): Promise<AddResult> {
  // The packages installed so far, which a failure lists.
  const installedPackages: Array<string> = []

  try {
    const entry = entries.find((candidate) => candidate.id === id)
    if (!entry) {
      const suggestions = closestIds({ input: id, ids: entries.map((entry) => entry.id) }).map(toShortId)
      summary(`No extension named ${input}`, 'failed', [...suggestions.map((suggestion) => `  kubb add ${suggestion}`), '  Browse all  kubb.dev/extensions'])
      process.exitCode = 1

      return
    }

    const { installed, configSource } = project ?? (await readProject({ cwd: options.cwd, configFile: options.foundConfig }))

    return await addEntry({ ...options, installed, configSource, entry, entries, summary, installedPackages })
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Add failed', 'failed', installedPackages.length ? [`  Packages  ${installedPackages.join(', ')} installed`] : ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}

/**
 * Installs registry extensions at their reviewed version, or the ones picked when `ids` is empty, and adds each
 * plugin or parser to `kubb.config.ts`. An adapter is printed as a snippet instead. Runs the ids one at a time, each
 * after the plugins it needs, and keeps a failed id's exit code. Ctrl+C or Esc stops the run. Refuses an extension
 * outside the running Kubb or Node.js version. Then installs the `runtimeDependencies` the project lacks, and sets
 * exit code 1 when that fails. With `dryRun`, stops after each preview.
 */
export async function run({ ids, configPath, yes, install, dryRun = false }: AddOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Add ')) })

  try {
    const registry = registryUrl()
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
    const declined = new Set<string>()
    let current: Project | undefined = project
    for (const [index, id] of inDependencyOrder({ ids: picked, entries }).entries()) {
      const idSummary = openBlock({ index, title: toShortId(id), summary })
      const result = await addExtension({
        id,
        input: named.get(id) ?? id,
        entries,
        project: current,
        foundConfig,
        cwd,
        yes,
        install,
        dryRun,
        summary: idSummary,
        declined,
      })
      if (result === 'canceled') return
      // A real run changed the files, so the next id reads them again. A dry run wrote nothing, so the next id previews from the config this one planned.
      current = dryRun && current ? { ...current, configSource: result?.plannedSource ?? current.configSource } : undefined
    }
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Add failed', 'failed', ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}
