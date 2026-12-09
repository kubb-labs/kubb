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
import type { Summary } from '../../ui/summary.ts'
import { fetchRegistryIndex, incompatibility, inDependencyOrder, installSpec, registryUrl, summarize } from '../../utils/registry.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { confirmEntry, failedEdit, forEachId, pickExtensions, toRegistryIds } from '../extensionCommand.ts'
import type { StepOptions, StepResult } from '../extensionCommand.ts'
import { createInstaller } from '../../packageManager/Installer.ts'
import { createPackageManager } from '../../packageManager/PackageManager.ts'
import { canProvide, providesByDefault } from '../../utils/capabilities.ts'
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

type AddContext = {
  entries: Array<RegistryEntry>
  foundConfig: string | undefined
  cwd: string
  yes: boolean
  install: boolean
  dryRun: boolean
  /**
   * The ids the user declined in this run, so a later id does not ask about them again.
   */
  declined: Set<string>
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
  needs: Array<string>
  /**
   * The capabilities `entry` requires that no plugin provides.
   */
  unprovided: Array<string>
  preview: ConfigPreview | undefined
  bundled: Array<string>
  specs: Array<string>
  runtime: Map<string, string>
  runtimeSpecs: Array<string>
}

/** Prints the import and the `defineConfig` property to merge into `kubb.config.ts` by hand. */
function logSnippets(targets: Array<ConfigTarget>): void {
  const snippets = targets.map(({ artifact, manifest }) => {
    const call = `${manifest.export}()`
    const property: Record<ExtensionManifest['kind'], string> = {
      plugin: `plugins: [..., ${call}],`,
      adapter: `adapter: ${call},`,
      parser: `parsers: [..., ${call}],`,
    }

    return [`import { ${manifest.export} } from '${artifact.package}'`, '', property[manifest.kind]].join('\n')
  })
  logBlock(['Add the import to your Kubb config and merge the property into its defineConfig call:', '', ...snippets])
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
  const reason = failedEdit(result.outcomes)
  if (reason !== undefined) return { reason }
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

/** The ids picked from the registry extensions the project has not installed, less the ones that ship with `kubb`. */
async function pickToAdd({
  entries,
  cwd,
  registry,
  summary,
}: {
  entries: Array<RegistryEntry>
  cwd: string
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

  const installed = await readInstalledPackages({ root: cwd })
  // The extensions that ship with `kubb` count as installed, as `kubb list` and Kubb Studio count them.
  const packages = new Set([...installed.map((item) => item.package), ...BUNDLED_PACKAGES])
  const addable = entries.filter((entry) => !packages.has(entry.artifact.package))
  if (!addable.length) {
    summary('No extensions to add', 'success', ['  Every extension the registry lists is installed.'])

    return []
  }

  return pickExtensions({ command: 'add', message: `Pick the extensions to add · ${addable.length} not installed`, entries: addable, summary })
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

/**
 * The registry entry to add for a capability no plugin in the config provides: one that provides it with its default
 * options, is not an adapter, and runs on this Kubb and Node.js version, an official one first.
 */
function defaultProvider({ name, entries, self }: { name: string; entries: Array<RegistryEntry>; self: ExtensionManifest }): RegistryEntry | undefined {
  const providers = entries.filter(
    (candidate) =>
      candidate.manifest.name !== self.name &&
      candidate.manifest.kind !== extensionKinds.adapter &&
      !incompatibility(candidate.manifest) &&
      providesByDefault({ manifest: candidate.manifest, name }),
  )

  return providers.find((candidate) => candidate.type === 'official') ?? providers[0]
}

/**
 * The plugins `manifest` needs (`names`), the ones in the config (`present`), and the registry entries of the rest
 * (`missing`). A `requires` capability counts as a need for the plugin that provides it, and is `unprovided` when none
 * does. A plugin the config calls that lists the capability under any option values fills it, since the options in the
 * config file are not read here. `conditional` holds the ones that provide a capability only with an option set.
 */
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
}): { names: Array<string>; present: Array<string>; conditional: Array<string>; unprovided: Array<string>; missing: Array<RegistryEntry> } {
  const byName = new Map(entries.map((candidate) => [candidate.manifest.name, candidate]))
  const inConfig = (name: string) => {
    const dependency = byName.get(name)

    return dependency ? !!configSource?.includes(`${dependency.manifest.export}(`) : installed.some((item) => item.manifest?.name === name)
  }
  const known = [
    ...entries.map((candidate) => candidate.manifest),
    ...installed.flatMap((item) => (item.manifest && !byName.has(item.manifest.name) ? item.manifest : [])),
  ]
  const called = (other: ExtensionManifest) => other.name !== manifest.name && !!configSource?.includes(`${other.export}(`)
  const resolved = (manifest.requires ?? []).map((name) => {
    const configured = known.filter((other) => canProvide({ manifest: other, name }) && called(other))
    const provider = configured.find((other) => providesByDefault({ manifest: other, name }))

    return {
      name,
      provider: (provider ?? configured[0])?.name ?? defaultProvider({ name, entries, self: manifest })?.manifest.name,
      conditional: !provider && configured.length > 0,
    }
  })
  const names = [...new Set([...(manifest.dependencies ?? []), ...resolved.flatMap((item) => item.provider ?? [])])]
  const conditional = resolved.flatMap((item) => (item.conditional && item.provider ? item.provider : []))
  const unprovided = resolved.filter((item) => !item.provider).map((item) => item.name)
  const present = names.filter(inConfig)
  const missing = configFile ? names.filter((name) => !present.includes(name)).flatMap((name) => byName.get(name) ?? []) : []

  return { names, present, conditional, unprovided, missing }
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

function dependencyStatus({
  name,
  present,
  conditional,
  targets,
}: {
  name: string
  present: Array<string>
  conditional: Array<string>
  targets: Array<RegistryEntry>
}): string {
  if (conditional.includes(name)) return `${name} ${styleText('yellow', '✓ installed, needs an option')}`
  if (present.includes(name)) return `${name} ${styleText('green', '✓ installed')}`

  return targets.some((target) => target.manifest.name === name) ? `${name} ${styleText('cyan', '+ adding')}` : `${name} ${styleText('yellow', 'missing')}`
}

function planAdd({
  entry,
  kind,
  adding,
  skipped,
  names,
  present,
  conditional,
  unprovided,
  configFile,
  configSource,
  installed,
  cwd,
}: {
  entry: RegistryEntry
  kind: string
  adding: Array<RegistryEntry>
  skipped: Array<RegistryEntry>
  names: Array<string>
  present: Array<string>
  conditional: Array<string>
  unprovided: Array<string>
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
    needs: [
      ...names.map((name) => dependencyStatus({ name, present, conditional, targets })),
      ...unprovided.map((name) => `${name} ${styleText('yellow', 'no plugin provides it')}`),
    ],
    unprovided,
    preview,
    bundled,
    specs,
    runtime,
    runtimeSpecs: toRuntimeSpecs(runtime),
  }
}

function logPlan({ plan, install }: { plan: AddPlan; install: boolean }): void {
  const { entry, kind, configName, needs, preview, specs, runtimeSpecs } = plan
  const { artifact, manifest } = entry
  logStep(`${kind} ${styleText('cyan', manifest.name)} v${artifact.version} · ${summarize(manifest.description)}`)
  logBlock([
    ...(needs.length ? [`Needs     ${needs.join('  ')}`] : []),
    install ? `Installs  ${specs.join('  ')}` : 'Installs  nothing (--no-install)',
    ...(install && runtimeSpecs.length ? [`Runtime   ${runtimeSpecs.join('  ')}`] : []),
    configName ? `Config    ${configName}` : `Config    prints the ${manifest.kind} snippet to add`,
    ...previewLines(preview),
  ])
}

function finishDryRun({ plan, configSource, summary }: { plan: AddPlan; configSource: string | undefined; summary: Summary }): StepResult {
  const { kind, configFile, configName, targets, preview } = plan
  // The real run installs first and only then fails on the edit, so the dry run has to say it.
  if (configFile && configSource === undefined) {
    process.exitCode = 1
    summary(`${kind} not added`, 'failed', [`Could not read ${configName}. Check the path passed with --config.`])

    return undefined
  }
  if (!configName) logSnippets(targets)
  summary(`${kind} not added`, 'planned', ['Dry run: nothing was installed or written. Run the same command without --dry-run to add it.'])

  return preview && 'lines' in preview ? { plannedSource: preview.source } : undefined
}

/**
 * Installs the extensions, then the runtime libraries they need. Returns the `Packages` line of the summary, and
 * whether the runtime libraries failed to install.
 */
async function installTargets({ plan, install, cwd }: { plan: AddPlan; install: boolean; cwd: string }): Promise<{ packages: string; runtimeFailed: boolean }> {
  if (!install) return { packages: 'installation skipped (--no-install)', runtimeFailed: false }
  const { targets, specs, bundled, runtime } = plan
  const installer = createInstaller({ packageManager: await createPackageManager({ cwd }) })
  const names = [...targets.filter((target) => specs.includes(installSpec(target.artifact))).map((target) => target.artifact.package), ...bundled]
  await installer.install({ packages: specs, names: names.join(', ') })
  const runtimeFailed = !(await installRuntimeDependencies({ runtime, installer }))

  return { packages: `${names.length + (runtimeFailed ? 0 : runtime.size)} installed with ${installer.packageManager.name}`, runtimeFailed }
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
      const { outcomes, changed } = await editConfigFile({ filePath: configFile, ...toConfigEdits([target]) })
      const reason = failedEdit(outcomes)
      if (reason !== undefined) throw new Error(reason)
      if (changed) configured.push(target)
      logStep(`${target.manifest.export}() configured in ${configName}`)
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
  const { specs, runtimeSpecs, skipped, unprovided } = plan

  return [
    ...(!install ? [`Install ${specs.join(' ')} to use it.`] : []),
    ...((!install || runtimeFailed) && runtimeSpecs.length ? [`Add ${runtimeSpecs.join(' ')} to your app's dependencies.`] : []),
    ...(skipped.length ? [`Missing plugins  ${skipped.map((target) => target.manifest.name).join(', ')}`] : []),
    ...(unprovided.length ? [`Missing  a plugin that provides ${unprovided.join(', ')}`] : []),
    manual ? 'Add the snippet above, then run kubb generate.' : 'Next     kubb generate',
  ]
}

/** Asks `Add it?`, then installs the packages, writes the config, and prints the closing summary. */
async function applyAdd({ plan, summary, cwd, yes, install, declined }: AddContext & { plan: AddPlan; summary: Summary }): Promise<StepResult> {
  const answer = await confirmEntry({ command: 'add', entry: plan.entry, yes, declined, summary })
  if (answer !== true) return answer

  const { entry, kind, skipped, unprovided } = plan
  const { packages, runtimeFailed } = await installTargets({ plan, install, cwd })
  const { configured, unconfigured } = await writeConfig(plan)
  const manual = unconfigured.length > 0
  const adapter = entry.manifest.kind === extensionKinds.adapter
  // A plugin or parser the command could not write into the config is a failure a caller can act on; an adapter never gets written.
  if (manual && !adapter) process.exitCode = 1
  if (manual) logSnippets(unconfigured)
  const dependenciesMissing = skipped.length > 0 || unprovided.length > 0
  const title = summaryTitle({ kind, adapter, manual, dependenciesMissing, runtimeFailed, configured: configured.length > 0, install })
  summary(title, manual || dependenciesMissing || runtimeFailed ? 'warning' : 'success', [
    `  Packages  ${packages}`,
    ...configured.map((target) => styleText('green', `  + ${target.manifest.export}()`)),
    '',
    ...nextSteps({ plan, install, runtimeFailed, manual }),
    `Options  kubb.dev/extensions/${entry.id}`,
  ])
}

/** Adds one extension: the question about the plugins it needs, its preview, and then {@link applyAdd}. */
async function addEntry({ entry, plannedSource, summary, ...context }: AddContext & StepOptions): Promise<StepResult> {
  const { entries, foundConfig, cwd, yes, install, dryRun, declined } = context
  const kind = pascalCase(entry.manifest.kind)
  const configFile = configFileFor({ manifest: entry.manifest, foundConfig })
  const [installed, configSource] = await Promise.all([
    readInstalledPackages({ root: cwd }),
    plannedSource ?? (foundConfig ? read(foundConfig).catch(() => undefined) : undefined),
  ])
  const { names, present, conditional, unprovided, missing } = readDependencies({ manifest: entry.manifest, entries, installed, configSource, configFile })
  // A plugin declined earlier in this run is not asked about again, and a dry run previews the recommended answer.
  const asked = missing.filter((dependency) => !declined.has(dependency.id))
  const withDependencies = await confirmDependencies({ entry, missing: asked, yes: yes || dryRun })
  if (withDependencies === undefined) {
    summary('Add canceled', 'canceled', [`  ${kind}  ${entry.manifest.name}`, '  No changes made'])

    return 'canceled'
  }

  const adding = withDependencies ? asked : []
  const skipped = missing.filter((dependency) => !adding.includes(dependency))
  for (const dependency of skipped) declined.add(dependency.id)
  const plan = planAdd({ entry, kind, adding, skipped, names, present, conditional, unprovided, configFile, configSource, installed, cwd })
  logPlan({ plan, install })
  if (dryRun) return finishDryRun({ plan, configSource, summary })

  return applyAdd({ ...context, plan, summary })
}

/**
 * Installs registry extensions at their reviewed version, or the ones picked when `ids` is empty, and adds each
 * plugin or parser to `kubb.config.ts`. An adapter is printed as a snippet instead. Runs the ids one at a time, each
 * after the plugins it needs. Refuses an extension outside the running Kubb or Node.js version. Then installs the
 * `runtimeDependencies` the project lacks, and sets exit code 1 when that fails. With `dryRun`, stops after each preview.
 */
export async function run({ ids, configPath, yes, install, dryRun = false }: AddOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Add ')) })

  try {
    const registry = registryUrl()
    const named = toRegistryIds({ command: 'add', ids, yes })
    const entries = await withSpinner({ message: 'Reading the registry', promise: fetchRegistryIndex({ registry }) })
    const picked = named.length ? named : await pickToAdd({ entries, cwd, registry, summary })
    const foundConfig = configPath ? path.resolve(configPath) : findConfigFile(cwd)
    const context: AddContext = { entries, foundConfig, cwd, yes, install, dryRun, declined: new Set() }
    await forEachId({
      command: 'add',
      ids: inDependencyOrder({ ids: picked, entries }),
      entries,
      summary,
      step: (options) => addEntry({ ...context, ...options }),
    })
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Add failed', 'failed', ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}
