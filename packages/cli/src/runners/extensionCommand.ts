import process from 'node:process'
import * as clack from '@clack/prompts'
import type { ConfigEditOutcome } from '@internals/shared'
import { getErrorMessage, pascalCase } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import type { RegistryArtifact, RegistryEntry } from '@kubb/core'
import { withCommandRun } from '../ui/commandRun.ts'
import { isInteractiveRun, logIntro } from '../ui/intro.ts'
import { logError, logWarn } from '../ui/log.ts'
import { createSummary } from '../ui/summary.ts'
import type { Summary } from '../ui/summary.ts'
import { exitCode, exitCodeOf } from '../utils/exitCode.ts'
import { groupedPicker } from '../ui/groupedPicker.ts'
import {
  byShortId,
  closestIds,
  extensionOption,
  isCommunityId,
  isRegistryMatch,
  searchWords,
  summarize,
  toRegistryId,
  toShortId,
  verifyIntegrity,
} from '../utils/registry.ts'
import type { PackageManager } from '../packageManager/packageManager.ts'

/**
 * How one id ended: `canceled` stops the run, and a dry run hands on the config source it planned, since it wrote
 * nothing.
 */
export type StepResult = 'canceled' | { plannedSource: string } | undefined

/**
 * What `forEachId` hands each id: its registry entry, the config source the id before planned in a dry run, and the
 * summary that closes its block.
 */
export type StepOptions = { entry: RegistryEntry; plannedSource: string | undefined; summary: Summary }

/**
 * The registry ids in `ids`, each once. Throws before anything runs on an id that is not `owner/slug` or `slug`, and on
 * no ids when the run cannot show a picker.
 */
export function toRegistryIds({ command, ids, yes }: { command: string; ids: Array<string>; yes: boolean }): Array<string> {
  if (!ids.length && !isInteractiveRun({ yes }))
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: 'Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.',
      help: `Run \`kubb ${command} plugin-zod --yes\`, or run \`kubb ${command}\` in a terminal to pick from a list.`,
    })

  return [...new Set(ids.map(toRegistryId))]
}

/**
 * Asks which of `entries` to pick: the official extensions first, then the community ones, each sorted by short id.
 * Typing filters, word by word, on the id, package, display name, and description in memory, so it never waits on the
 * network. Picking nothing ends the run with a canceled summary.
 */
export async function pickExtensions({
  command,
  message,
  entries,
  summary,
}: {
  command: string
  message: string
  entries: Array<RegistryEntry>
  summary: Summary
}): Promise<Array<string>> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const toOption = (entry: RegistryEntry) => extensionOption({ id: entry.id, text: summarize(entry.manifest.description) })
  const { official = [], community = [] } = Object.groupBy(entries.toSorted(byShortId), (entry) => (isCommunityId(entry.id) ? 'community' : 'official'))
  const ids = await groupedPicker({
    message,
    groups: [
      { title: 'Official', options: official.map(toOption) },
      { title: 'Community', options: community.map(toOption) },
    ],
    filter: (search, option) => {
      const entry = byId.get(option.value)
      return !!entry && isRegistryMatch({ entry, words: searchWords(search) })
    },
  })
  if (ids?.length) return ids
  summary(`${pascalCase(command)} canceled`, 'canceled', ['  No changes made'])

  return []
}

/**
 * Runs `step` for one id, in a block of its own after the first id. An id the registry does not list, or a step that
 * throws, fails only this id.
 */
async function runId({
  command,
  id,
  index,
  entries,
  plannedSource,
  summary,
  step,
}: {
  command: string
  id: string
  index: number
  entries: Array<RegistryEntry>
  plannedSource: string | undefined
  summary: Summary
  step: (options: StepOptions) => Promise<StepResult>
}): Promise<StepResult> {
  if (index > 0) logIntro({ title: toShortId(id) })
  const idSummary = index > 0 ? createSummary(process.hrtime()) : summary
  const entry = entries.find((candidate) => candidate.id === id)
  if (!entry) {
    const suggestions = closestIds({ input: id, ids: entries.map((candidate) => candidate.id) }).map(toShortId)
    idSummary(`No extension named ${toShortId(id)}`, 'failed', [
      ...suggestions.map((suggestion) => `  kubb ${command} ${suggestion}`),
      '  Browse all  kubb.dev/extensions',
    ])
    process.exitCode = exitCode.failure

    return undefined
  }

  try {
    return await step({ entry, plannedSource, summary: idSummary })
  } catch (error) {
    logError(errorText(error))
    idSummary(`${pascalCase(command)} failed`, 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)

    return undefined
  }
}

/**
 * Runs `step` for each id in turn, each ending with its own summary. `canceled` stops the run.
 */
export async function forEachId({
  command,
  ids,
  entries,
  summary,
  step,
}: {
  command: string
  ids: Array<string>
  entries: Array<RegistryEntry>
  summary: Summary
  step: (options: StepOptions) => Promise<StepResult>
}): Promise<void> {
  let plannedSource: string | undefined
  for (const [index, id] of ids.entries()) {
    const options = { command, id, index, entries, plannedSource, summary, step }
    // An id after the first prints a block and an outcome of its own, so it is also a run of its own.
    const result = await (index > 0 ? withCommandRun({ command }, () => runId(options)) : runId(options))
    if (result === 'canceled') return
    plannedSource = result?.plannedSource ?? plannedSource
  }
}

/**
 * Asks `Add it?` or `Remove it?`, unless `yes`. A no ends the id with a canceled summary and adds it to `declined`.
 * Returns `true` to go on, `canceled` for Ctrl+C or Esc, and `undefined` for a no.
 */
export async function confirmEntry({
  command,
  entry,
  yes,
  declined,
  summary,
}: {
  command: string
  entry: RegistryEntry
  yes: boolean
  declined: Set<string>
  summary: Summary
}): Promise<true | 'canceled' | undefined> {
  const confirmed = yes || (await clack.confirm({ message: `${pascalCase(command)} it?`, initialValue: true }))
  if (confirmed === true) return true
  summary(`${pascalCase(command)} canceled`, 'canceled', [`  ${pascalCase(entry.manifest.kind)}  ${entry.manifest.name}`, '  No changes made'])
  declined.add(entry.id)

  return clack.isCancel(confirmed) ? 'canceled' : undefined
}

/**
 * Why a config edit did not apply, or `undefined` when every edit did.
 */
export function failedEdit(outcomes: Array<ConfigEditOutcome>): string | undefined {
  const failed = outcomes.find((outcome) => !outcome.applied)

  return failed && (failed.reason ?? 'the config file was not changed')
}

/**
 * The text to log for a failed step: a coded diagnostic, such as `KUBB_INTEGRITY_MISMATCH`, with its
 * code and help, and any other error by its message.
 */
export function errorText(error: unknown): string {
  return Diagnostics.isError(error) ? Diagnostics.format(Diagnostics.from(error)).join('\n') : getErrorMessage(error)
}

/**
 * Checks extensions against the tarball hashes the Kubb registry reviewed. Before the install, it
 * reads the hash the project's package registry lists. With `installed`, it reads the hash the
 * lockfile recorded, so a registry cannot list one tarball and serve another. Throws
 * `KUBB_INTEGRITY_MISMATCH` on another hash, and warns for each version whose hash it could not read.
 */
export async function checkTarballs({
  packageManager,
  artifacts,
  installed = false,
}: {
  packageManager: PackageManager
  artifacts: Array<RegistryArtifact>
  installed?: boolean
}): Promise<void> {
  const lookup = (spec: string) => (installed ? packageManager.installedIntegrity(spec) : packageManager.integrity(spec))
  const { unverified } = await verifyIntegrity({ artifacts, lookup, installed })
  for (const spec of unverified)
    logWarn(
      installed
        ? `Could not read the tarball hash of ${spec} from the lockfile, so the installed tarball is not checked.`
        : `Could not read the tarball hash of ${spec} from the package registry, so it installs without the integrity check.`,
    )
}
