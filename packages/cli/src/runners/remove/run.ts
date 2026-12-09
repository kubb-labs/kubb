import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { BUNDLED_PACKAGES, ConfigEditOperation, extensionKinds, editConfig, editConfigFile, findConfigFile, readConfig, readImports } from '@internals/shared'
import type { ConfigEdit } from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, readInstalledPackages } from '@kubb/core'
import type { InstalledPackage, RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import type { Summary } from '../../ui/summary.ts'
import { canProvide } from '../../utils/capabilities.ts'
import { fetchRegistryIndex, inDependencyOrder, registryUrl } from '../../utils/registry.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { confirmEntry, failedEdit, forEachId, pickExtensions, toRegistryIds } from '../extensionCommand.ts'
import type { StepOptions, StepResult } from '../extensionCommand.ts'
import { createInstaller } from '../../packageManager/Installer.ts'
import { createPackageManager } from '../../packageManager/PackageManager.ts'

export type RemoveOptions = {
  /**
   * Registry ids, each `owner/slug` or a bare `slug` for an official extension. Picked from the installed ones when empty.
   */
  ids: Array<string>
  configPath?: string
  yes: boolean
  uninstall: boolean
  dryRun?: boolean
}

type RemoveContext = {
  entries: Array<RegistryEntry>
  configFile: string
  configName: string
  cwd: string
  yes: boolean
  uninstall: boolean
  dryRun: boolean
  /**
   * The ids the user kept in this run, by answering no or by keeping a plugin that needs them.
   */
  kept: Set<string>
}

/** What removing `entry` edits and uninstalls, worked out before the preview. */
/** An extension that needs the one being removed, for a `capability` when it does not name it in `dependencies`. */
type Dependent = { entry: RegistryEntry; capability?: string }

type RemovePlan = {
  entry: RegistryEntry
  kind: string
  edits: Array<ConfigEdit>
  preview: { source: string; changed: boolean }
  bundled: boolean
  stillImported: boolean
  uninstalls: boolean
  version: string
}

/** The lines of `before` that `after` no longer has, trimmed. */
function removedLines({ before, after }: { before: string; after: string }): Array<string> {
  const remaining = after.split('\n')
  return before
    .split('\n')
    .filter((line) => {
      const index = remaining.indexOf(line)
      if (index !== -1) remaining.splice(index, 1)
      return index === -1 && line.trim() !== ''
    })
    .map((line) => line.trim())
}

/** The ids picked from the installed extensions the registry lists, except adapters and the extensions that ship with `kubb`. */
async function pickToRemove({ entries, cwd, summary }: { entries: Array<RegistryEntry>; cwd: string; summary: Summary }): Promise<Array<string>> {
  const installed = new Set((await readInstalledPackages({ root: cwd })).map((item) => item.package))
  const removable = entries.filter(
    (entry) => installed.has(entry.artifact.package) && entry.manifest.kind !== extensionKinds.adapter && !BUNDLED_PACKAGES.includes(entry.artifact.package),
  )
  if (!removable.length) {
    summary('No installed extensions to remove', 'success', ['  Adapters and extensions that ship with kubb are not listed.'])

    return []
  }

  return pickExtensions({ command: 'remove', message: 'Pick the extensions to remove', entries: removable, summary })
}

/** Ends this id with a failed summary and exit code 1. */
function fail({ summary, title, lines }: { summary: Summary; title: string; lines: Array<string> }): undefined {
  summary(title, 'failed', lines)
  process.exitCode = 1
}

/**
 * The registry extensions that run in the config `source` and need `entry`: by name, or for a `capability` that
 * `entry` is the only running plugin to provide. Installed plugins the registry does not list count as providers.
 */
function dependentsOf({
  entry,
  entries,
  installed,
  source,
}: {
  entry: RegistryEntry
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  source: string
}): Array<Dependent> {
  // Only calls that run count: a plugin Studio switched off is a comment, as in Studio's own check.
  const view = readConfig(source)
  const running = new Set(
    view.managed
      ? view.configs.flatMap((config) => [...config.plugins, ...(config.parsers ?? [])].filter((call) => !call.disabled).map((call) => call.packageName))
      : [],
  )
  const active = entries.filter((other) => other.id !== entry.id && running.has(other.artifact.package))
  const listed = new Set(entries.map((other) => other.artifact.package))
  const providers = [
    ...active.map((other) => ({ package: other.artifact.package, manifest: other.manifest })),
    ...installed.flatMap((item) =>
      item.manifest && running.has(item.package) && !listed.has(item.package) ? { package: item.package, manifest: item.manifest } : [],
    ),
  ]
  const provides = running.has(entry.artifact.package)
  const soleCapability = (other: RegistryEntry) =>
    (other.manifest.requires ?? []).find(
      (name) =>
        provides &&
        canProvide({ manifest: entry.manifest, name }) &&
        !providers.some((provider) => provider.package !== other.artifact.package && canProvide({ manifest: provider.manifest, name })),
    )

  return active.flatMap((other) => {
    if (other.manifest.dependencies?.includes(entry.manifest.name)) return { entry: other }
    const capability = soleCapability(other)

    return capability ? { entry: other, capability } : []
  })
}

/** Fails `entry`, which `dependents` need, or skips and keeps it without a failure when the user kept all of them. */
function refuseDependents({
  entry,
  dependents,
  kept,
  summary,
}: {
  entry: RegistryEntry
  dependents: Array<Dependent>
  kept: Set<string>
  summary: Summary
}): undefined {
  const names = dependents.map((other) => other.entry.manifest.name).join(', ')
  const verb = dependents.length === 1 ? 'needs' : 'need'
  const capability = dependents.every((other) => other.capability === dependents[0]?.capability) ? dependents[0]?.capability : undefined
  if (dependents.every((other) => kept.has(other.entry.id))) {
    kept.add(entry.id)
    summary('Remove skipped', 'canceled', [`  ${pascalCase(entry.manifest.kind)}  ${entry.manifest.name}`, `  You kept ${names}, which ${verb} it.`])

    return undefined
  }
  if (capability)
    return fail({
      summary,
      title: `${names} ${verb} ${capability}, which only ${entry.manifest.name} provides`,
      lines: [`  Remove ${names} first, or add another plugin that provides ${capability}.`],
    })

  return fail({ summary, title: `${names} ${verb} ${entry.manifest.name}`, lines: [`  Remove ${names} first.`] })
}

/** The plan for removing `entry` from the config `source`, or why the edit does not apply. */
function planRemove({
  entry,
  installed,
  source,
  uninstall,
}: {
  entry: RegistryEntry
  installed: Array<InstalledPackage>
  source: string
  uninstall: boolean
}): RemovePlan | { reason: string } {
  const { artifact, manifest } = entry
  const edits = [
    {
      operation: ConfigEditOperation.REMOVE_EXTENSION,
      ...(manifest.kind === extensionKinds.parser ? { kind: extensionKinds.parser } : {}),
      plugin: artifact.package,
    },
  ]
  const preview = editConfig({ source, edits })
  const reason = failedEdit(preview.outcomes)
  if (reason !== undefined) return { reason }

  const versions = new Map(installed.map((item) => [item.package, item.version]))
  // Bundled extensions leave the config but stay installed.
  const bundled = BUNDLED_PACKAGES.includes(artifact.package)
  // Another `defineConfig` entry can still import it, and uninstalling it then breaks the config.
  // An edited config that cannot be read back counts as still importing it, so nothing is uninstalled on a guess.
  const imports = readImports(preview.source)
  const stillImported = !('imports' in imports) || imports.imports.includes(artifact.package)

  return {
    entry,
    kind: pascalCase(manifest.kind),
    edits,
    preview,
    bundled,
    stillImported,
    uninstalls: uninstall && !bundled && !stillImported && versions.has(artifact.package),
    version: versions.get(artifact.package) ?? artifact.version,
  }
}

function packageLine({ entry, bundled, stillImported, uninstalls }: RemovePlan): string {
  const { artifact } = entry
  if (uninstalls) return `Uninstalls ${artifact.package}`
  if (bundled) return `Keeps     ${artifact.package}, which ships with kubb`
  if (stillImported) return `Keeps     ${artifact.package}, which another config entry still imports`

  return 'Uninstalls nothing'
}

/** Asks `Remove it?`, then writes the config edit, uninstalls the package, and prints the closing summary. */
async function applyRemove({
  plan,
  summary,
  configFile,
  configName,
  cwd,
  yes,
  kept,
}: RemoveContext & { plan: RemovePlan; summary: Summary }): Promise<StepResult> {
  const answer = await confirmEntry({ command: 'remove', entry: plan.entry, yes, declined: kept, summary })
  if (answer !== true) return answer

  const { entry, kind, edits, preview, uninstalls } = plan
  const { artifact, manifest } = entry
  if (preview.changed) {
    const reason = failedEdit((await editConfigFile({ filePath: configFile, edits })).outcomes)
    if (reason !== undefined) return fail({ summary, title: `Could not edit ${configName}`, lines: [`  ${reason}`] })
    logStep(`${manifest.export}() removed from ${configName}`)
  }
  const installer = createInstaller({ packageManager: await createPackageManager({ cwd }) })
  if (uninstalls) await installer.uninstall({ packages: [artifact.package], names: artifact.package })

  summary(`${kind} removed`, 'success', [
    `  Packages  ${uninstalls ? `${artifact.package} uninstalled with ${installer.packageManager.name}` : 'none uninstalled'}`,
    '',
    'Next     kubb generate',
  ])
}

/** Removes one extension: its checks, its preview, and then {@link applyRemove}. */
async function removeEntry({ entry, plannedSource, summary, ...context }: RemoveContext & StepOptions): Promise<StepResult> {
  const { entries, configFile, configName, cwd, uninstall, dryRun, kept } = context
  if (entry.manifest.kind === extensionKinds.adapter)
    return fail({ summary, title: 'The adapter cannot be removed', lines: [`  A config needs one adapter. Change it in ${configName} by hand.`] })
  const [installed, source] = await Promise.all([readInstalledPackages({ root: cwd }), plannedSource ?? read(configFile)])
  const dependents = dependentsOf({ entry, entries, installed, source })
  if (dependents.length) return refuseDependents({ entry, dependents, kept, summary })
  const plan = planRemove({ entry, installed, source, uninstall })
  if ('reason' in plan) return fail({ summary, title: `Could not edit ${configName}`, lines: [`  ${plan.reason}`] })
  if (!plan.preview.changed && !plan.uninstalls) {
    summary(`${entry.manifest.name} is not in the project`, 'success', ['  No changes made'])

    return undefined
  }

  logStep(`${plan.kind} ${styleText('cyan', entry.manifest.name)} v${plan.version}`)
  logBlock([
    `Config    ${configName}`,
    ...removedLines({ before: source, after: plan.preview.source }).map((line) => styleText('red', `  - ${line}`)),
    packageLine(plan),
  ])
  if (dryRun) {
    summary(`${plan.kind} not removed`, 'planned', ['Dry run: nothing was uninstalled or written. Run the same command without --dry-run to remove it.'])

    return { plannedSource: plan.preview.source }
  }

  return applyRemove({ ...context, plan, summary })
}

/**
 * Removes plugins or parsers from `kubb.config.ts` and uninstalls their packages, or the ones picked when `ids` is
 * empty. Runs the ids one at a time, each before the plugins it needs. Refuses the adapter and an extension another
 * one in the config depends on. With `dryRun`, stops after each preview.
 */
export async function run({ ids, configPath, yes, uninstall, dryRun = false }: RemoveOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Remove ')) })

  try {
    const named = toRegistryIds({ command: 'remove', ids, yes })
    const configFile = configPath ? path.resolve(configPath) : findConfigFile(cwd)
    if (!configFile)
      throw new Diagnostics.Error({
        code: Diagnostics.code.configNotFound,
        severity: 'error',
        message: 'No kubb.config.ts found. Pass its path with --config.',
        help: 'Run `kubb remove <id> --config <path>`.',
      })
    const entries = await withSpinner({ message: 'Reading the registry', promise: fetchRegistryIndex({ registry: registryUrl() }) })
    const picked = named.length ? named : await pickToRemove({ entries, cwd, summary })
    const configName = path.relative(cwd, configFile) || configFile
    const context: RemoveContext = { entries, configFile, configName, cwd, yes, uninstall, dryRun, kept: new Set() }
    await forEachId({
      command: 'remove',
      ids: inDependencyOrder({ ids: picked, entries, dependentsFirst: true }),
      entries,
      summary,
      step: (options) => removeEntry({ ...context, ...options }),
    })
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}
