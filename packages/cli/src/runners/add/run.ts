import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { BUNDLED_PACKAGES, ConfigEditOperation, extensionKinds, editConfig, editConfigFile, findConfigFile, readImports } from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, type ExtensionManifest, type InstalledPackage, readInstalledPackages, type RegistryDetail, type RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logStep, logWarn, reportError } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import { closestIds, fetchRegistryIndex, incompatibility, installSpec, registryUrl, toRegistryId, toShortId } from '../../utils/registry.ts'
import { detectPackageManager, type PackageManagerInfo } from '../init/utils.ts'
import { installWithSpinner } from '../installWithSpinner.ts'

export type AddOptions = {
  /**
   * `owner/slug`, or a bare `slug` for an official extension. Asked for when omitted.
   */
  id?: string
  configPath?: string
  yes: boolean
  install: boolean
  dryRun?: boolean
}

type ConfigTarget = Pick<RegistryDetail, 'artifact' | 'manifest'>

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

async function selectExtension({
  entries,
  versions,
  registry,
}: {
  entries: Array<RegistryEntry>
  versions: Map<string, unknown>
  registry: string
}): Promise<string | undefined> {
  if (!entries.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.registryFailed,
      severity: 'error',
      message: `The registry at ${registry} lists no extensions.`,
      help: 'Check that `KUBB_REGISTRY` points at a Kubb registry, or unset it to use https://kubb.dev/registry.',
    })

  // Filters in memory, so typing never waits on the network.
  const searchText = new Map(entries.map((entry) => [entry.id, `${entry.id} ${entry.manifest.displayName} ${entry.manifest.description}`.toLowerCase()]))
  const options = entries
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map((entry) => {
      const installed = versions.has(entry.artifact.package)
      return { value: entry.id, label: toShortId(entry.id), hint: installed ? 'installed' : summarize(entry.manifest.description), disabled: installed }
    })

  const id = await clack.autocomplete({
    message: `Add an extension · ${entries.length} in the registry`,
    placeholder: 'Search',
    options,
    filter: (search, option) => searchText.get(option.value)?.includes(search.toLowerCase()) ?? false,
  })
  return clack.isCancel(id) ? undefined : id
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

/** The first sentence of a registry description, cut to one terminal line. */
function summarize(description: string, max = 64): string {
  const sentence = description.split(/\.\s/)[0]!.replace(/\.$/, '')
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence
}

type Summary = ReturnType<typeof createSummary>

/** The extension to add, with what the project already has. */
type Extension = {
  cwd: string
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  versions: Map<string, string | undefined>
  /** The config's source, `undefined` when there is no config or it cannot be read. */
  configSource: string | undefined
  entry: RegistryEntry
  /** The config to edit. `undefined` for an adapter, which is never written. */
  configFile: string | undefined
  configName: string | undefined
}

/** What the run adds: the extension, the plugins it needs that the user chose to add too, and the packages to install. */
type Plan = {
  dependencies: Array<string>
  missing: Array<RegistryEntry>
  withDependencies: boolean
  targets: Array<RegistryEntry>
  inConfig: (name: string) => boolean
  specs: Array<string>
  bundled: Array<string>
  preview: ReturnType<typeof previewConfig> | undefined
}

const kindOf = (entry: RegistryEntry) => pascalCase(entry.manifest.kind)

/** The registry id from `input`. `--yes` cannot ask for one, so it needs `input`. */
function toInputId({ input, yes }: { input: string | undefined; yes: boolean }): string | undefined {
  if (!input && yes)
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: 'Pass a registry id, such as plugin-zod, when using --yes.',
      help: 'Run `kubb add plugin-zod --yes`, or drop `--yes` to pick from a list.',
    })
  return input ? toRegistryId(input) : undefined
}

/** The registry index, the installed packages, and the config source, read in parallel. A config that cannot be read is `undefined`. */
function readProject({ registry, cwd, configFile }: { registry: string; cwd: string; configFile: string | undefined }) {
  return withSpinner({
    message: 'Reading the registry',
    promise: Promise.all([
      fetchRegistryIndex({ registry }),
      readInstalledPackages({ root: cwd }),
      configFile ? read(configFile).catch(() => undefined) : undefined,
    ]),
  })
}

/** The registry entry for `id`, or `undefined` after printing the closest ids. */
function findEntry({ entries, id, input, summary }: { entries: Array<RegistryEntry>; id: string; input: string | undefined; summary: Summary }) {
  const entry = entries.find((candidate) => candidate.id === id)
  if (entry) return entry
  const suggestions = closestIds({ input: id, ids: entries.map((entry) => entry.id) }).map(toShortId)
  summary(`No extension named ${input ?? id}`, 'failed', [...suggestions.map((suggestion) => `  kubb add ${suggestion}`), '  Browse all  kubb.dev/extensions'])
  process.exitCode = 1
  return undefined
}

/** Refuses an extension the running Kubb or Node.js cannot use, and a plugin or parser without a config to add it to. */
function assertAddable({ manifest }: RegistryEntry, configFile: string | undefined): void {
  const problem = incompatibility(manifest)
  if (problem)
    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleExtension,
      severity: 'error',
      message: problem,
      help: 'Upgrade Kubb or Node.js to a version the extension supports.',
    })
  if (manifest.kind !== extensionKinds.adapter && !configFile)
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: 'No kubb.config.ts found. Run `kubb init` first, or pass --config.',
      help: 'Run `kubb init` to create a config, or pass its path with `--config`.',
    })
}

/** Reads the registry and the project, and finds the extension to add. Returns `undefined` when the run ends here. */
async function resolveExtension({
  input,
  configPath,
  yes,
  summary,
}: {
  input: string | undefined
  configPath: string | undefined
  yes: boolean
  summary: Summary
}): Promise<Extension | undefined> {
  const cwd = process.cwd()
  const registry = registryUrl()
  const inputId = toInputId({ input, yes })
  const foundConfig = configPath ? path.resolve(configPath) : findConfigFile(cwd)
  const [entries, installed, configSource] = await readProject({ registry, cwd, configFile: foundConfig })
  const versions = new Map(installed.map((item) => [item.package, item.version]))

  const id = inputId ?? (await selectExtension({ entries, versions, registry }))
  if (!id) {
    summary('Add canceled', 'canceled', ['  No changes made'])
    return undefined
  }
  const entry = findEntry({ entries, id, input, summary })
  if (!entry) return undefined
  assertAddable(entry, foundConfig)

  const configFile = entry.manifest.kind === extensionKinds.adapter ? undefined : foundConfig
  const configName = configFile && (path.relative(cwd, configFile) || configFile)
  return { cwd, entries, installed, versions, configSource, entry, configFile, configName }
}

/** The package specs to install: each target not installed yet, the extension itself, and the default parsers a new parser brings in. */
function toSpecs({ extension, targets, preview }: { extension: Extension; targets: Array<RegistryEntry>; preview: Plan['preview'] }) {
  const { configSource, versions, entry } = extension
  // The default parsers written next to a new parser come with `kubb`. A strict node_modules layout
  // only lets the config import direct dependencies, so they are installed at the project's `kubb` version.
  // A preview with lines parsed both sources, so both import lists are known here.
  const importsOf = (source: string) => {
    const result = readImports(source)
    return 'imports' in result ? result.imports : []
  }
  const before = importsOf(configSource ?? '')
  const added = preview && 'lines' in preview ? importsOf(preview.source).filter((name) => !before.includes(name)) : []
  const bundled = BUNDLED_PACKAGES.filter((name) => added.includes(name) && !versions.has(name) && !targets.some((target) => target.artifact.package === name))
  const kubbVersion = versions.get('kubb')
  const specs = [
    ...targets.filter((target) => target === entry || !versions.has(target.artifact.package)).map((target) => installSpec(target.artifact)),
    ...bundled.map((name) => (kubbVersion ? `${name}@${kubbVersion}` : name)),
  ]
  return { specs, bundled }
}

/** Works out what to add, asking whether to add the plugins the extension needs. Returns `undefined` when the user cancels. */
async function planAdd({ extension, yes }: { extension: Extension; yes: boolean }): Promise<Plan | undefined> {
  const { entries, installed, configSource, entry, configFile } = extension
  const byName = new Map(entries.map((candidate) => [candidate.manifest.name, candidate]))
  const inConfig = (name: string) => {
    const dependency = byName.get(name)
    return dependency ? !!configSource?.includes(`${dependency.manifest.export}(`) : installed.some((item) => item.manifest?.name === name)
  }
  const dependencies = entry.manifest.dependencies ?? []
  const missing = configFile ? dependencies.filter((name) => !inConfig(name)).flatMap((name) => byName.get(name) ?? []) : []
  const withDependencies = await confirmDependencies({ entry, missing, yes })
  if (withDependencies === undefined) return undefined

  const targets = [...(withDependencies ? missing : []), entry]
  const preview = configFile && configSource !== undefined ? previewConfig({ details: targets, source: configSource }) : undefined
  return { dependencies, missing, withDependencies, targets, inConfig, preview, ...toSpecs({ extension, targets, preview }) }
}

/** Prints the extension, the plugins it needs, the packages to install, and the config lines to add. */
function logPreview({ extension, plan, install }: { extension: Extension; plan: Plan; install: boolean }): void {
  const { entry, configName } = extension
  const { artifact, manifest } = entry
  const { dependencies, targets, inConfig, specs, preview } = plan
  const dependencyStatus = (name: string) => {
    if (inConfig(name)) return `${name} ${styleText('green', '✓ installed')}`
    return targets.some((target) => target.manifest.name === name) ? `${name} ${styleText('cyan', '+ adding')}` : `${name} ${styleText('yellow', 'missing')}`
  }
  logStep(`${kindOf(entry)} ${styleText('cyan', manifest.name)} v${artifact.version} · ${summarize(manifest.description)}`)
  logBlock([
    ...(dependencies.length ? [`Needs     ${dependencies.map(dependencyStatus).join('  ')}`] : []),
    install ? `Installs  ${specs.join('  ')}` : 'Installs  nothing (--no-install)',
    configName ? `Config    ${configName}` : `Config    prints the ${manifest.kind} snippet to add`,
    ...(preview && 'lines' in preview ? preview.lines.map((line) => styleText('green', `  + ${line}`)) : []),
    ...(preview && 'reason' in preview ? [styleText('yellow', `  cannot edit it: ${preview.reason}`)] : []),
  ])
}

/** Installs the planned packages and returns their names. */
async function installTargets({
  extension,
  plan,
  packageManager,
}: {
  extension: Extension
  plan: Plan
  packageManager: PackageManagerInfo
}): Promise<Array<string>> {
  const { specs, targets, bundled } = plan
  const names = [...targets.filter((target) => specs.includes(installSpec(target.artifact))).map((target) => target.artifact.package), ...bundled]
  await installWithSpinner({ packages: specs, names: names.join(', '), packageManager, cwd: extension.cwd })
  return names
}

/** Writes each target into the config. A target the config cannot take is returned in `unconfigured`, for the snippet. */
async function editTargets({ extension, targets }: { extension: Extension; targets: Array<RegistryEntry> }) {
  const { configFile, configName, entry } = extension
  const configured: Array<RegistryEntry> = []
  if (!configFile) return { configured, unconfigured: [entry] }
  const unconfigured: Array<RegistryEntry> = []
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
  return { configured, unconfigured }
}

/** The verdict of a run that got to the install. */
function addTitle({
  kind,
  manual,
  dependenciesMissing,
  configured,
  install,
}: {
  kind: string
  manual: boolean
  dependenciesMissing: boolean
  configured: boolean
  install: boolean
}) {
  if (manual) return `${kind} needs configuration`
  if (dependenciesMissing) return 'Plugin configured; dependencies missing'
  if (!configured) return `${kind} already configured`
  return install ? `${kind} ready` : `${kind} configured`
}

/** Prints the snippet for what the config could not take, and the summary. */
function finishAdd({
  extension,
  plan,
  install,
  packages,
  configured,
  unconfigured,
  summary,
}: {
  extension: Extension
  plan: Plan
  install: boolean
  packages: string
  configured: Array<RegistryEntry>
  unconfigured: Array<RegistryEntry>
  summary: Summary
}): void {
  const { entry } = extension
  const manual = unconfigured.length > 0
  // A plugin or parser the command could not write into the config is a failure a caller can act on; an adapter never gets written.
  if (manual && entry.manifest.kind !== extensionKinds.adapter) process.exitCode = 1
  if (manual) logBlock(['Add the import to your Kubb config and merge the property into its defineConfig call:', '', ...unconfigured.map(toSnippet)])
  const dependenciesMissing = !plan.withDependencies && plan.missing.length > 0
  const title = addTitle({ kind: kindOf(entry), manual, dependenciesMissing, configured: configured.length > 0, install })
  summary(title, manual || dependenciesMissing ? 'warning' : 'success', [
    `  Packages  ${packages}`,
    ...configured.map((target) => styleText('green', `  + ${target.manifest.export}()`)),
    '',
    ...nextSteps({ plan, install, manual, dependenciesMissing }),
    `Options  kubb.dev/extensions/${entry.id}`,
  ])
}

/** What the user does next: install the packages, add the missing plugins, or add the snippet, then generate. */
function nextSteps({ plan, install, manual, dependenciesMissing }: { plan: Plan; install: boolean; manual: boolean; dependenciesMissing: boolean }) {
  return [
    ...(install ? [] : [`Install ${plan.specs.join(' ')} to use it.`]),
    ...(dependenciesMissing ? [`Missing plugins  ${plan.missing.map((target) => target.manifest.name).join(', ')}`] : []),
    manual ? 'Add the snippet above, then run kubb generate.' : 'Next     kubb generate',
  ]
}

/**
 * Stops before anything is installed when the config to edit cannot be read: the edit would fail after the install.
 * Returns `true` when the run ends here.
 */
function stopOnUnreadableConfig({ extension, summary }: { extension: Extension; summary: Summary }): boolean {
  const { configFile, configSource, configName, entry } = extension
  if (!configFile || configSource !== undefined) return false
  process.exitCode = 1
  summary(`${kindOf(entry)} not added`, 'failed', [`Could not read ${configName}. Check the path passed with --config.`])
  return true
}

/** Ends a dry run after the preview: prints the snippet for an adapter, and says nothing was changed. */
function finishDryRun({ extension, targets, summary }: { extension: Extension; targets: Array<RegistryEntry>; summary: Summary }): void {
  if (!extension.configName) logBlock(['Add the import to your Kubb config and merge the property into its defineConfig call:', '', ...targets.map(toSnippet)])
  summary(`${kindOf(extension.entry)} not added`, 'planned', ['Dry run: nothing was installed or written. Run the same command without --dry-run to add it.'])
}

/** Installs the planned packages, edits the config, and prints the summary. */
async function applyPlan({
  extension,
  plan,
  install,
  installedPackages,
  summary,
}: {
  extension: Extension
  plan: Plan
  install: boolean
  installedPackages: Array<string>
  summary: Summary
}): Promise<void> {
  const packageManager = await detectPackageManager(extension.cwd)
  if (install) installedPackages.push(...(await installTargets({ extension, plan, packageManager })))
  const { configured, unconfigured } = await editTargets({ extension, targets: plan.targets })
  const packages = install ? `${installedPackages.length} installed with ${packageManager.name}` : 'installation skipped (--no-install)'
  finishAdd({ extension, plan, install, packages, configured, unconfigured, summary })
}

/**
 * Installs an extension from the Kubb registry at its reviewed version and, for a plugin or a parser,
 * adds it to `kubb.config.ts`, offering to add the plugins it needs as well. An adapter is never
 * written: the command prints the snippet to swap it in by hand. Without an id, asks which one.
 * Previews the packages and config lines before asking. Refuses when the running Kubb or Node.js
 * version is outside its compatibility, or when the config cannot be read. With `dryRun`, stops after
 * the preview: installs nothing and leaves the config as it is.
 */
export async function run({ id: input, configPath, yes, install, dryRun = false }: AddOptions): Promise<void> {
  const summary = createSummary(process.hrtime())
  const installedPackages: Array<string> = []
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Add ')) })

  try {
    const extension = await resolveExtension({ input, configPath, yes, summary })
    if (!extension) return
    const canceled = () => summary('Add canceled', 'canceled', [`  ${kindOf(extension.entry)}  ${extension.entry.manifest.name}`, '  No changes made'])
    // A dry run asks nothing and previews the recommended answer.
    const plan = await planAdd({ extension, yes: yes || dryRun })
    if (!plan) return canceled()
    logPreview({ extension, plan, install })
    if (stopOnUnreadableConfig({ extension, summary })) return
    if (dryRun) return finishDryRun({ extension, targets: plan.targets, summary })

    const confirmed = yes || (await clack.confirm({ message: 'Add it?', initialValue: true }))
    if (clack.isCancel(confirmed) || !confirmed) return canceled()
    await applyPlan({ extension, plan, install, installedPackages, summary })
  } catch (error) {
    reportError(error)
    summary('Add failed', 'failed', installedPackages.length ? [`  Packages  ${installedPackages.join(', ')} installed`] : ['  No changes made'])
    process.exitCode = 1
  }
}
