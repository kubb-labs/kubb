import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { RUNTIME_LIBRARIES_MISSING } from '@internals/shared'
import { pascalCase } from '@internals/utils'
import { readInstalledPackages } from '@kubb/core'
import type { RegistryEntry } from '@kubb/core'
import { pluralize } from '../../ui/text.ts'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep, logWarn } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import { formatTable } from '../../ui/table.ts'
import {
  bumpOf,
  byShortId,
  extensionOption,
  fetchRegistryIndex,
  incompatibility,
  installSpec,
  isOutdated,
  registryUrl,
  toRegistryId,
  toShortId,
} from '../../utils/registry.ts'
import { exitCode, exitCodeOf } from '../../utils/exitCode.ts'
import { checkTarballs, errorText } from '../extensionCommand.ts'
import { createInstaller } from '../../packageManager/installer.ts'
import { createPackageManager } from '../../packageManager/packageManager.ts'
import { installRuntimeDependencies, missingRuntimeDependencies, toRuntimeSpecs } from '../runtimeDependencies.ts'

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
}

/** The title of the closing summary when nothing gets installed: a named id that failed comes first. */
function noUpdatesTitle({ notUpdated, outdated }: { notUpdated: Array<string>; outdated: Array<unknown> }): string {
  if (notUpdated.length) return 'Some extensions not updated'

  return outdated.length ? 'No compatible updates available' : 'Already up to date'
}

/** The title of the closing summary: the first problem the user has to act on, or `Update complete`. */
function summaryTitle({ namedFailed, runtimeFailed }: { namedFailed: boolean; runtimeFailed: boolean }): string {
  // Checked before the runtime libraries, so Studio never reads a skipped named id as a successful update
  if (namedFailed) return 'Some extensions not updated'
  if (runtimeFailed) return `Extensions updated; ${RUNTIME_LIBRARIES_MISSING}`

  return 'Update complete'
}

/**
 * Moves installed extensions to the version the registry pins. Shows each version change with its
 * bump, asks which to install with majors left out, and installs them. After the extensions, installs
 * the `runtimeDependencies` of the new versions that the project lacks as regular dependencies. When
 * that install fails, it warns and sets exit code 1. With `dryRun`, only lists the updates and installs nothing.
 */
export async function run({ ids, dryRun, yes }: UpdateOptions): Promise<void> {
  const cwd = process.cwd()
  const hrStart = process.hrtime()
  const installedPackages: Array<string> = []
  const summary = createSummary(hrStart)
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Update ')) })

  try {
    const wanted = new Set(ids.map(toRegistryId))
    const [entries, installed] = await withSpinner({
      step: 'registry',
      message: 'Checking the registry',
      promise: Promise.all([fetchRegistryIndex({ registry: registryUrl() }), readInstalledPackages({ root: cwd })]),
    })
    const versions = new Map(installed.map((item) => [item.package, item.version]))

    const tracked = entries.filter((entry) => versions.has(entry.artifact.package) && (!wanted.size || wanted.has(entry.id)))
    // Named ids that do not update. A caller that named one, such as Studio, must not read the run as a successful update.
    const notUpdated: Array<string> = []
    for (const id of wanted) {
      if (tracked.some((entry) => entry.id === id)) continue
      logWarn(`${id} is not installed, or not in the registry.`)
      notUpdated.push(id)
      process.exitCode = exitCode.failure
    }

    const current = ({ artifact }: RegistryEntry) => versions.get(artifact.package)
    const isMajor = (entry: RegistryEntry) => bumpOf({ installed: current(entry), latest: entry.artifact.version }) === 'major'
    const outdated = tracked.filter((entry) => isOutdated({ installed: current(entry), latest: entry.artifact.version }))
    const proposals = outdated.filter((entry) => {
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

    if (!proposals.length) {
      // A named id that did not update fails the command, so the outcome is not a success.
      summary(
        tracked.length ? noUpdatesTitle({ notUpdated, outdated }) : 'No installed extensions to update',
        outdated.length || notUpdated.length ? 'warning' : 'success',
        [`  ${tracked.length - outdated.length} of ${tracked.length} up to date`, ...(ids.length ? ['', `No updates for ${ids.join(', ')}.`] : [])],
      )
      return
    }

    if (tracked.length) {
      const header = ['Extension', 'Current', 'Latest', '']
      const rows = tracked.map((entry) => {
        if (!outdated.includes(entry)) return [entry.artifact.package, current(entry) ?? '-', 'up to date', '']
        const bump = bumpOf({ installed: current(entry), latest: entry.artifact.version }) ?? ''
        return [entry.artifact.package, current(entry) ?? 'not installed', entry.artifact.version, bump === 'major' ? 'major · breaking' : bump]
      })
      const lines = formatTable([header, ...rows])
      logStep(`Checked ${pluralize(tracked.length, 'extension')} against the registry`)
      logBlock([
        styleText('dim', lines[0]!),
        ...lines.slice(1).map((line, index) => {
          if (!outdated.includes(tracked[index]!)) return styleText('dim', line)
          return line.endsWith('major · breaking') ? styleText('yellow', line) : line
        }),
      ])
    }

    if (dryRun) {
      summary('Updates available', 'planned', [`Dry run: nothing was installed. Run kubb update to install ${proposals.length === 1 ? 'it' : 'them'}.`])
      return
    }

    // A major can break the generated code, so it is only picked for you when you named it.
    const defaults = proposals.filter((entry) => wanted.has(entry.id) || !isMajor(entry))
    const chosen = yes
      ? defaults.map((entry) => entry.id)
      : await clack.multiselect({
          message: 'Pick the extensions to update',
          options: proposals
            .toSorted(byShortId)
            .map((entry) =>
              extensionOption({ id: entry.id, text: `${current(entry) ?? 'not installed'} → ${entry.artifact.version}${isMajor(entry) ? ' · major' : ''}` }),
            ),
          initialValues: defaults.map((entry) => entry.id),
          required: false,
        })
    if (clack.isCancel(chosen)) {
      summary('Update canceled', 'canceled', ['  No changes made'])
      return
    }
    const selected = proposals.filter((entry) => chosen.includes(entry.id))

    const skipped = proposals
      .filter((entry) => !selected.includes(entry))
      .map((entry) => {
        const kind = pascalCase(entry.manifest.kind)
        return `  ${styleText('dim', 'Skipped')}  ${kind} ${entry.artifact.package} ${entry.artifact.version}  ${styleText('dim', `run kubb update ${toShortId(entry.id)} later`)}`
      })
    if (!selected.length) {
      summary('No updates installed', 'canceled', ['  No updates selected.', ...skipped])
      return
    }

    const packageManager = await createPackageManager({ cwd })
    await checkTarballs({ packageManager, artifacts: selected.map(({ artifact }) => artifact) })
    const installer = createInstaller({ packageManager })
    const names = selected.map(({ artifact }) => artifact.package).join(', ')
    await installer.install({ packages: selected.map(({ artifact }) => installSpec(artifact)), names })
    await checkTarballs({ packageManager, artifacts: selected.map(({ artifact }) => artifact), installed: true })
    installedPackages.push(...selected.map((entry) => entry.artifact.package))
    // A new version can list a library the old one did not, such as `zod` for a plugin that now generates schemas
    const runtime = missingRuntimeDependencies({ targets: selected, versions })
    const runtimeFailed = !(await installRuntimeDependencies({ runtime, installer }))
    if (!runtimeFailed) installedPackages.push(...runtime.keys())

    const namedFailed = notUpdated.length > 0
    summary(summaryTitle({ namedFailed, runtimeFailed }), namedFailed || runtimeFailed ? 'warning' : 'success', [
      `  Packages  ${installedPackages.length} installed with ${installer.packageManager.name}${skipped.length ? ` · ${skipped.length} skipped` : ''}`,
      ...skipped,
      '',
      'Next: run kubb generate to regenerate with the new versions.',
      ...(runtimeFailed ? ['', `Add ${toRuntimeSpecs(runtime).join(' ')} to your app's dependencies.`] : []),
    ])
  } catch (error) {
    logError(errorText(error))
    summary('Update failed', 'failed', installedPackages.length ? [`  Packages  ${installedPackages.join(', ')} installed`] : ['  No changes made'])
    process.exitCode = exitCodeOf(error)
  }
}
