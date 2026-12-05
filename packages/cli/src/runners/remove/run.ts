import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { BUNDLED_PACKAGES, ConfigEditOperation, extensionKinds, editConfig, editConfigFile, findConfigFile, readConfig, readImports } from '@internals/shared'
import type { ConfigEdit, ConfigEditOutcome } from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, readInstalledPackages } from '@kubb/core'
import type { InstalledPackage, RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary, openBlock } from '../../ui/summary.ts'
import type { Summary } from '../../ui/summary.ts'
import {
  byShortId,
  closestIds,
  extensionFilter,
  extensionOption,
  fetchRegistryIndex,
  inRemovalOrder,
  registryUrl,
  summarize,
  toRegistryId,
  toShortId,
} from '../../utils/registry.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { detectPackageManager, uninstallPackages } from '../init/utils.ts'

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

type Project = {
  installed: Array<InstalledPackage>
  source: string
}

/**
 * How one id ended, when the ids after it need to know: `canceled` stops the run, and a dry run hands on the config
 * source it planned, since it wrote nothing.
 */
type RemoveResult = 'canceled' | { plannedSource: string } | undefined

type RemoveExtensionOptions = {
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
  configFile: string
  configName: string
  cwd: string
  yes: boolean
  uninstall: boolean
  dryRun: boolean
  summary: Summary
  /**
   * The ids the user kept in this run, by answering no or by keeping a plugin that needs them.
   */
  kept: Set<string>
}

type RemoveEntryOptions = Omit<RemoveExtensionOptions, 'id' | 'input' | 'project'> &
  Project & {
    entry: RegistryEntry
  }

/** What removing `entry` edits and uninstalls, worked out before the preview. */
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

async function readProject({ cwd, configFile }: { cwd: string; configFile: string }): Promise<Project> {
  const [installed, source] = await Promise.all([readInstalledPackages({ root: cwd }), read(configFile)])

  return { installed, source }
}

/**
 * The ids picked from the installed extensions the registry lists, except adapters and the extensions that ship with
 * `kubb`. Empty when there is nothing to remove, nothing is picked, or the prompt is canceled, after a summary that
 * says which.
 */
async function pickExtensions({
  entries,
  installed,
  summary,
}: {
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  summary: Summary
}): Promise<Array<string>> {
  const packages = new Set(installed.map((item) => item.package))
  const removable = entries
    .filter(
      (entry) => packages.has(entry.artifact.package) && entry.manifest.kind !== extensionKinds.adapter && !BUNDLED_PACKAGES.includes(entry.artifact.package),
    )
    .toSorted(byShortId)
  if (!removable.length) {
    summary('No installed extensions to remove', 'success', ['  Adapters and extensions that ship with kubb are not listed.'])

    return []
  }

  const ids = await clack.autocompleteMultiselect({
    message: 'Pick the extensions to remove',
    options: removable.map((entry) => extensionOption({ id: entry.id, text: summarize(entry.manifest.description) })),
    filter: extensionFilter(removable),
  })
  if (clack.isCancel(ids) || !ids.length) {
    summary('Remove canceled', 'canceled', ['  No changes made'])

    return []
  }

  return ids
}

/** Ends this id with a failed summary and exit code 1. */
function fail({ summary, title, lines }: { summary: Summary; title: string; lines: ReadonlyArray<string> }): undefined {
  summary(title, 'failed', lines)
  process.exitCode = 1
}

/** The registry extensions that need `entry` and run in the config `source`. */
function dependentsOf({ entry, entries, source }: { entry: RegistryEntry; entries: Array<RegistryEntry>; source: string }): Array<RegistryEntry> {
  // Only calls that run count: a plugin Studio switched off is a comment, as in Studio's own check.
  const view = readConfig(source)
  const running = new Set(
    view.managed
      ? view.configs.flatMap((config) => [...config.plugins, ...(config.parsers ?? [])].filter((call) => !call.disabled).map((call) => call.packageName))
      : [],
  )

  return entries.filter((other) => other.id !== entry.id && other.manifest.dependencies?.includes(entry.manifest.name) && running.has(other.artifact.package))
}

/**
 * Why `entry` cannot be removed: it is the adapter, or a plugin in the config needs it. When the user kept every plugin
 * that needs it in this run, the status is `canceled`, so the id is skipped without a failure.
 */
function refusalOf({
  entry,
  entries,
  source,
  configName,
  kept,
}: {
  entry: RegistryEntry
  entries: Array<RegistryEntry>
  source: string
  configName: string
  kept: Set<string>
}): { title: string; status: 'failed' | 'canceled'; lines: Array<string> } | undefined {
  const { manifest } = entry
  if (manifest.kind === extensionKinds.adapter)
    return { title: 'The adapter cannot be removed', status: 'failed', lines: [`  A config needs one adapter. Change it in ${configName} by hand.`] }
  const dependents = dependentsOf({ entry, entries, source })
  if (!dependents.length) return undefined
  const names = dependents.map((other) => other.manifest.name).join(', ')
  const verb = dependents.length === 1 ? 'needs' : 'need'
  if (dependents.every((other) => kept.has(other.id)))
    return {
      title: 'Remove skipped',
      status: 'canceled',
      lines: [`  ${pascalCase(manifest.kind)}  ${manifest.name}`, `  You kept ${names}, which ${verb} it.`],
    }

  return { title: `${names} ${verb} ${manifest.name}`, status: 'failed', lines: [`  Remove ${names} first.`] }
}

/** Why the first edit did not apply, or `undefined` when it did. */
function failedEdit(outcomes: Array<ConfigEditOutcome>): string | undefined {
  const outcome = outcomes[0]
  if (outcome?.applied) return undefined

  return outcome?.reason ?? 'the config file was not changed'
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

function logPlan({ plan, source, configName }: { plan: RemovePlan; source: string; configName: string }): void {
  logStep(`${plan.kind} ${styleText('cyan', plan.entry.manifest.name)} v${plan.version}`)
  logBlock([
    `Config    ${configName}`,
    ...removedLines({ before: source, after: plan.preview.source }).map((line) => styleText('red', `  - ${line}`)),
    packageLine(plan),
  ])
}

/** Writes the config edit and uninstalls the package, then prints the closing summary. */
async function writeRemoval({
  plan,
  configFile,
  configName,
  cwd,
  summary,
}: {
  plan: RemovePlan
  configFile: string
  configName: string
  cwd: string
  summary: Summary
}): Promise<void> {
  const { entry, kind, edits, preview, uninstalls } = plan
  const { artifact, manifest } = entry
  if (preview.changed) {
    const reason = failedEdit((await editConfigFile({ filePath: configFile, edits })).outcomes)
    if (reason !== undefined) return fail({ summary, title: `Could not edit ${configName}`, lines: [`  ${reason}`] })
    logStep(`${manifest.export}() removed from ${configName}`)
  }
  const packageManager = await detectPackageManager(cwd)
  if (uninstalls)
    await withSpinner({
      message: `Uninstalling ${artifact.package} with ${packageManager.name}`,
      promise: uninstallPackages({ packages: [artifact.package], packageManager, cwd }),
    })

  summary(`${kind} removed`, 'success', [
    `  Packages  ${uninstalls ? `${artifact.package} uninstalled with ${packageManager.name}` : 'none uninstalled'}`,
    '',
    'Next     kubb generate',
  ])
}

/** Asks `Remove it?`, then removes the extension. */
async function applyRemove({
  plan,
  configFile,
  configName,
  cwd,
  yes,
  summary,
  kept,
}: {
  plan: RemovePlan
  configFile: string
  configName: string
  cwd: string
  yes: boolean
  summary: Summary
  kept: Set<string>
}): Promise<RemoveResult> {
  const confirmed = yes || (await clack.confirm({ message: 'Remove it?', initialValue: true }))
  if (clack.isCancel(confirmed) || !confirmed) {
    summary('Remove canceled', 'canceled', [`  ${plan.kind}  ${plan.entry.manifest.name}`, '  No changes made'])
    kept.add(plan.entry.id)

    return clack.isCancel(confirmed) ? 'canceled' : undefined
  }

  await writeRemoval({ plan, configFile, configName, cwd, summary })
}

async function removeEntry({
  entry,
  entries,
  installed,
  source,
  configFile,
  configName,
  cwd,
  yes,
  uninstall,
  dryRun,
  summary,
  kept,
}: RemoveEntryOptions): Promise<RemoveResult> {
  const refusal = refusalOf({ entry, entries, source, configName, kept })
  if (refusal?.status === 'canceled') {
    kept.add(entry.id)
    summary(refusal.title, refusal.status, refusal.lines)

    return
  }
  if (refusal) return fail({ summary, title: refusal.title, lines: refusal.lines })
  const plan = planRemove({ entry, installed, source, uninstall })
  if ('reason' in plan) return fail({ summary, title: `Could not edit ${configName}`, lines: [`  ${plan.reason}`] })
  if (!plan.preview.changed && !plan.uninstalls) {
    summary(`${entry.manifest.name} is not in the project`, 'success', ['  No changes made'])

    return
  }

  logPlan({ plan, source, configName })
  if (dryRun) {
    summary(`${plan.kind} not removed`, 'planned', ['Dry run: nothing was uninstalled or written. Run the same command without --dry-run to remove it.'])

    return { plannedSource: plan.preview.source }
  }

  return applyRemove({ plan, configFile, configName, cwd, yes, summary, kept })
}

/**
 * Removes one extension: its checks, preview, confirmation, config edit, uninstall, and its own
 * summary. A failure sets the exit code and ends only this id. Ctrl+C or Esc at the confirmation
 * returns `canceled`, and a plain no adds this id to `kept`.
 */
async function removeExtension({ id, input, entries, project, summary, ...options }: RemoveExtensionOptions): Promise<RemoveResult> {
  try {
    const entry = entries.find((candidate) => candidate.id === id)
    if (!entry) {
      const suggestions = closestIds({ input: id, ids: entries.map((candidate) => candidate.id) }).map(toShortId)

      return fail({ summary, title: `No extension named ${input}`, lines: suggestions.map((suggestion) => `  kubb remove ${suggestion}`) })
    }
    const { installed, source } = project ?? (await readProject({ cwd: options.cwd, configFile: options.configFile }))

    return await removeEntry({ ...options, installed, source, entry, entries, summary })
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}

/** The config passed with `--config`, or the one found from `cwd`. Throws when there is none. */
function resolveConfigFile({ configPath, cwd }: { configPath: string | undefined; cwd: string }): string {
  const configFile = configPath ? path.resolve(configPath) : findConfigFile(cwd)
  if (!configFile)
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: 'No kubb.config.ts found. Pass its path with --config.',
      help: 'Run `kubb remove <id> --config <path>`.',
    })

  return configFile
}

/**
 * Removes plugins or parsers from `kubb.config.ts` and uninstalls their packages, or the ones picked when `ids` is
 * empty. Runs the ids one at a time, each before the plugins it needs, and keeps a failed id's exit code. Ctrl+C or
 * Esc stops the run. Refuses the adapter and an extension another one in the config depends on. With `dryRun`, stops
 * after each preview.
 */
export async function run({ ids, configPath, yes, uninstall, dryRun = false }: RemoveOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Remove ')) })

  try {
    if (!ids.length && !isInteractiveRun({ yes }))
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: 'Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.',
        help: 'Run `kubb remove plugin-zod --yes`, or run `kubb remove` in a terminal to pick from a list.',
      })
    // Every id is checked before the first one is removed, and an id named twice runs once.
    const named = new Map(ids.map((input) => [toRegistryId(input), input]))
    const configFile = resolveConfigFile({ configPath, cwd })
    const configName = path.relative(cwd, configFile) || configFile
    const [entries, project] = await withSpinner({
      message: 'Reading the registry',
      promise: Promise.all([fetchRegistryIndex({ registry: registryUrl() }), readProject({ cwd, configFile })]),
    })

    const picked = named.size ? [...named.keys()] : await pickExtensions({ entries, installed: project.installed, summary })
    const kept = new Set<string>()
    let current: Project | undefined = project
    for (const [index, id] of inRemovalOrder({ ids: picked, entries }).entries()) {
      const result = await removeExtension({
        id,
        input: named.get(id) ?? id,
        entries,
        project: current,
        configFile,
        configName,
        cwd,
        yes,
        uninstall,
        dryRun,
        summary: openBlock({ index, title: toShortId(id), summary }),
        kept,
      })
      if (result === 'canceled') return
      // A real run changed the files, so the next id reads them again. A dry run wrote nothing, so the next id previews from the config this one planned.
      current = dryRun && current ? { ...current, source: result?.plannedSource ?? current.source } : undefined
    }
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}
