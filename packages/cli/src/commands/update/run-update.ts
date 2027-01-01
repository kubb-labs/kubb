import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { exitCode, exitCodeOf, formatTable, isInteractiveRun, logBlock, logError, logIntro, logStep, logWarn, withSpinner } from '@kubb/core/internal/terminal'
import { defined, getErrorMessage, pascalCase, pluralize } from '@internals/utils'
import { readInstalledPackages } from '@kubb/core'
import type { RegistryEntry } from '@kubb/core'
import { createReport, createSummary } from '../../ui/command-summary.ts'
import type { CommandResult, Report, Summary, SummaryStatus } from '../../ui/command-summary.ts'
import {
  bumpOf,
  byShortId,
  extensionOption,
  fetchRegistryIndex,
  incompatibility,
  installSpec,
  isOutdated,
  toRegistryId,
  toShortId,
} from '../../registry/registry.ts'
import { Installer } from '../../package-manager/installer.ts'
import { createPackageManager } from '../../package-manager/package-manager.ts'
import { installRuntimeDependencies, missingRuntimeDependencies, toRuntimeSpecs } from '../../package-manager/runtime-dependencies.ts'

export type UpdateOptions = {
  /**
   * Registry ids to update. Empty updates every installed extension the registry lists.
   */
  ids: Array<string>
  /**
   * List the updates without installing anything.
   */
  dryRun: boolean
  yes: boolean
  /** Prints nothing and returns the result, for `--json`. */
  json?: boolean | undefined
}

/** The title of the closing summary when nothing gets installed: a named id that failed comes first. */
function noUpdatesTitle({ notUpdated, outdated }: { notUpdated: Array<string>; outdated: Array<unknown> }): string {
  if (notUpdated.length) return 'Some extensions not updated'

  return outdated.length ? 'No compatible updates available' : 'Already up to date'
}

/** The title of the closing summary: the first problem the user has to act on, or `Update complete`. */
function summaryTitle({ namedFailed, runtimeFailed }: { namedFailed: boolean; runtimeFailed: boolean }): string {
  if (namedFailed) return 'Some extensions not updated'
  if (runtimeFailed) return 'Extensions updated; runtime libraries missing'

  return 'Update complete'
}

/** Reads the installed version of an extension, or `undefined` when it is not installed. */
type CurrentVersion = (entry: RegistryEntry) => string | undefined

/** Named ids that are not installed or not in the registry. Warns about each and fails the command. */
function findUntracked({ wanted, tracked }: { wanted: Set<string>; tracked: Array<RegistryEntry> }): Array<string> {
  const untracked: Array<string> = []
  for (const id of wanted) {
    if (tracked.some((entry) => entry.id === id)) continue
    logWarn(`${id} is not installed, or not in the registry.`)
    untracked.push(id)
    process.exitCode = exitCode.failure
  }
  return untracked
}

/**
 * The outdated extensions this CLI version can run. Warns about each one it skips, and a skipped
 * named id is added to `notUpdated` and fails the command.
 */
function findProposals({
  outdated,
  wanted,
  notUpdated,
}: {
  outdated: Array<RegistryEntry>
  wanted: Set<string>
  notUpdated: Array<string>
}): Array<RegistryEntry> {
  return outdated.filter((entry) => {
    const problem = incompatibility(entry.manifest)
    if (problem) {
      logWarn(`Skipped ${entry.id}: ${problem}`)
      if (wanted.has(entry.id)) {
        notUpdated.push(entry.id)
        process.exitCode = exitCode.failure
      }
    }
    return !problem
  })
}

/** Prints the tracked extensions with their current and latest versions, and dims the ones that are up to date. */
function logVersions({ tracked, outdated, current }: { tracked: Array<RegistryEntry>; outdated: Array<RegistryEntry>; current: CurrentVersion }): void {
  const header = ['Extension', 'Current', 'Latest', '']
  const rows = tracked.map((entry) => {
    if (!outdated.includes(entry)) return [entry.artifact.package, current(entry) ?? '-', 'up to date', '']
    const bump = bumpOf({ installed: current(entry), latest: entry.artifact.version }) ?? ''
    return [entry.artifact.package, current(entry) ?? 'not installed', entry.artifact.version, bump === 'major' ? 'major · breaking' : bump]
  })
  const lines = formatTable([header, ...rows])
  logStep(`Checked ${pluralize(tracked.length, 'extension')} against the registry`)
  logBlock([
    styleText('dim', defined(lines[0])),
    ...lines.slice(1).map((line, index) => {
      if (!outdated.includes(defined(tracked[index]))) return styleText('dim', line)
      return line.endsWith('major · breaking') ? styleText('yellow', line) : line
    }),
  ])
}

/** The ids to update: the defaults with `yes`, otherwise what the user picks. A cancel symbol when the user cancels. */
async function chooseUpdates({
  proposals,
  wanted,
  current,
  yes,
}: {
  proposals: Array<RegistryEntry>
  wanted: Set<string>
  current: CurrentVersion
  yes: boolean
}) {
  const isMajor = (entry: RegistryEntry) => bumpOf({ installed: current(entry), latest: entry.artifact.version }) === 'major'
  // A major can break the generated code, so it is only picked for you when you named it.
  const defaults = proposals.filter((entry) => wanted.has(entry.id) || !isMajor(entry))
  if (yes) return defaults.map((entry) => entry.id)

  return clack.multiselect({
    message: 'Pick the extensions to update',
    options: proposals
      .toSorted(byShortId)
      .map((entry) =>
        extensionOption({ id: entry.id, text: `${current(entry) ?? 'not installed'} → ${entry.artifact.version}${isMajor(entry) ? ' · major' : ''}` }),
      ),
    initialValues: defaults.map((entry) => entry.id),
    required: false,
  })
}

/** The summary lines for the proposals the user left out. */
function skippedLines({ proposals, selected }: { proposals: Array<RegistryEntry>; selected: Array<RegistryEntry> }): Array<string> {
  return proposals
    .filter((entry) => !selected.includes(entry))
    .map((entry) => {
      const kind = pascalCase(entry.manifest.kind)
      return `  ${styleText('dim', 'Skipped')}  ${kind} ${entry.artifact.package} ${entry.artifact.version}  ${styleText('dim', `run kubb update ${toShortId(entry.id)} later`)}`
    })
}

type UpdateRun = Pick<UpdateOptions, 'ids' | 'dryRun' | 'yes'> & {
  cwd: string
  summary: Summary
  report: Report | undefined
  /** Filled as packages install, so a failure can name what is already installed. */
  installedPackages: Array<string>
}

type Changes = { report: Report | undefined; entries: Array<RegistryEntry>; current: CurrentVersion; status: SummaryStatus }

/** Records one outcome for each version change, for a run that prints JSON. */
function recordChanges({ report, entries, current, status }: Changes): void {
  for (const entry of entries) {
    const { package: name, version } = entry.artifact
    const from = current(entry)
    report?.summary({ id: toShortId(entry.id), package: name, version, from })(`${name} ${from ?? 'unknown'} → ${version}`, status, [])
  }
}

type NoUpdates = Pick<UpdateRun, 'ids' | 'summary'> & { tracked: Array<RegistryEntry>; outdated: Array<RegistryEntry>; notUpdated: Array<string> }

/** Ends a run that found nothing to install. A named id that did not update fails the command, so the outcome is not a success. */
function summarizeNoUpdates({ ids, tracked, outdated, notUpdated, summary }: NoUpdates): void {
  summary(
    tracked.length ? noUpdatesTitle({ notUpdated, outdated }) : 'No installed extensions to update',
    outdated.length || notUpdated.length ? 'warning' : 'success',
    [`  ${tracked.length - outdated.length} of ${tracked.length} up to date`, ...(ids.length ? ['', `No updates for ${ids.join(', ')}.`] : [])],
  )
}

/** The closing line of a dry run. */
function dryRunLine(count: number): string {
  return `Dry run: nothing was installed. Run kubb update to install ${count === 1 ? 'it' : 'them'}.`
}

/** The closing lines that name the runtime libraries to add by hand, after their install failed. */
function runtimeHint({ runtime, runtimeFailed }: { runtime: Parameters<typeof toRuntimeSpecs>[0]; runtimeFailed: boolean }): Array<string> {
  return runtimeFailed ? ['', `Add ${toRuntimeSpecs(runtime).join(' ')} to your app's dependencies.`] : []
}

type Install = Pick<UpdateRun, 'cwd' | 'installedPackages'> & { selected: Array<RegistryEntry>; versions: Map<string, string | undefined> }

/** Installs the selected extensions, then the runtime libraries their new versions list and the project lacks. */
async function installUpdates({ selected, versions, cwd, installedPackages }: Install) {
  const installer = new Installer({ packageManager: await createPackageManager({ cwd }) })
  const names = selected.map(({ artifact }) => artifact.package).join(', ')
  await installer.install({ packages: selected.map(({ artifact }) => installSpec(artifact)), names })
  installedPackages.push(...selected.map((entry) => entry.artifact.package))
  // A new version can list a library the old one did not, such as `zod` for a plugin that now generates schemas
  const runtime = missingRuntimeDependencies({ targets: selected, versions })
  const runtimeFailed = !(await installRuntimeDependencies({ runtime, installer }))
  if (!runtimeFailed) installedPackages.push(...runtime.keys())

  return { installer, runtime, runtimeFailed }
}

/** Finds the updates, asks which to install, and installs them. Ends with the summary of what it did. */
async function update({ ids, dryRun, yes, cwd, summary, report, installedPackages }: UpdateRun): Promise<void> {
  const wanted = new Set(ids.map(toRegistryId))
  const [entries, installed] = await withSpinner({
    message: 'Checking the registry',
    promise: Promise.all([fetchRegistryIndex(), readInstalledPackages({ root: cwd })]),
  })
  const versions = new Map(installed.map((item) => [item.package, item.version]))

  const tracked = entries.filter((entry) => versions.has(entry.artifact.package) && (!wanted.size || wanted.has(entry.id)))
  // Named ids that do not update. A caller that named one, such as Studio, must not read the run as a successful update.
  const notUpdated = findUntracked({ wanted, tracked })

  const current: CurrentVersion = ({ artifact }) => versions.get(artifact.package)
  const outdated = tracked.filter((entry) => isOutdated({ installed: current(entry), latest: entry.artifact.version }))
  const proposals = findProposals({ outdated, wanted, notUpdated })

  if (!proposals.length) {
    summarizeNoUpdates({ ids, tracked, outdated, notUpdated, summary })
    return
  }

  if (tracked.length) logVersions({ tracked, outdated, current })
  const record = (changed: Array<RegistryEntry>, status: SummaryStatus) => recordChanges({ report, entries: changed, current, status })

  if (dryRun) {
    record(proposals, 'planned')
    summary('Updates available', 'planned', [dryRunLine(proposals.length)])
    return
  }

  const chosen = await chooseUpdates({ proposals, wanted, current, yes })
  if (clack.isCancel(chosen)) {
    summary('Update canceled', 'canceled', ['  No changes made'])
    return
  }
  const selected = proposals.filter((entry) => chosen.includes(entry.id))

  const skipped = skippedLines({ proposals, selected })
  if (!selected.length) {
    summary('No updates installed', 'canceled', ['  No updates selected.', ...skipped])
    return
  }

  const { installer, runtime, runtimeFailed } = await installUpdates({ selected, versions, cwd, installedPackages })

  record(selected, 'success')
  record(
    proposals.filter((entry) => !selected.includes(entry)),
    'canceled',
  )
  const namedFailed = notUpdated.length > 0
  summary(summaryTitle({ namedFailed, runtimeFailed }), namedFailed || runtimeFailed ? 'warning' : 'success', [
    `  Packages  ${installedPackages.length} installed with ${installer.packageManager.name}${skipped.length ? ` · ${skipped.length} skipped` : ''}`,
    ...skipped,
    '',
    'Next: run kubb generate to regenerate with the new versions.',
    ...runtimeHint({ runtime, runtimeFailed }),
  ])
}

/**
 * Moves installed extensions to the version the registry pins. Shows each version change with its
 * bump, asks which to install with majors left out, and installs them. After the extensions, installs
 * the `runtimeDependencies` of the new versions that the project lacks as regular dependencies. When
 * only that install fails, it warns and sets exit code 3. With `dryRun`, only lists the updates and installs nothing.
 */
export async function run({ ids, dryRun, yes, json = false }: UpdateOptions): Promise<CommandResult | undefined> {
  const cwd = process.cwd()
  const installedPackages: Array<string> = []
  const report = json ? createReport() : undefined
  const summary = report?.summary() ?? createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Update ')) })

  try {
    await update({ ids, dryRun, yes, cwd, summary, report, installedPackages })
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Update failed', 'failed', installedPackages.length ? [`  Packages  ${installedPackages.join(', ')} installed`] : ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }

  return report?.result({ dryRun })
}
