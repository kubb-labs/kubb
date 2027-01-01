import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import type { ConfigEditOutcome } from '@kubb/core/internal'
import { exitCode, exitCodeOf, isInteractiveRun, logError, logIntro } from '@kubb/core/internal/terminal'
import { getErrorMessage, pascalCase } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import type { RegistryEntry } from '@kubb/core'
import { createReport, createSummary } from '../ui/command-summary.ts'
import type { Report, Summary } from '../ui/command-summary.ts'
import { groupedPicker } from '../ui/grouped-picker.ts'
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
} from '../registry/registry.ts'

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
export function toRegistryIds({
  command,
  ids,
  yes,
  json = false,
}: {
  command: string
  ids: Array<string>
  yes: boolean
  json?: boolean | undefined
}): Array<string> {
  // No picker without a person to pick from it, and none under `--json`, which owns stdout.
  if (!ids.length && (json || !isInteractiveRun({ yes }))) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: 'Pass registry ids, such as plugin-zod, when using --yes or --json, outside a terminal, or as an AI coding agent.',
      help: `Run \`kubb ${command} plugin-zod --yes\`, or run \`kubb ${command}\` in a terminal to pick from a list.`,
    })
  }

  return [...new Set(ids.map(toRegistryId))]
}

function toPickerOption({ id, manifest }: RegistryEntry) {
  return extensionOption({ id, text: summarize(manifest.description) })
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
  const { official = [], community = [] } = Object.groupBy(entries.toSorted(byShortId), (entry) => (isCommunityId(entry.id) ? 'community' : 'official'))
  const ids = await groupedPicker({
    message,
    groups: [
      { title: 'Official', options: official.map(toPickerOption) },
      { title: 'Community', options: community.map(toPickerOption) },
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
 * Starts a command: prints its intro, and gives the `summary` that closes it. With `json`, it prints nothing, and
 * `report` collects what the command returns.
 */
export function startCommand({ command, yes, dryRun, json }: { command: string; yes: boolean; dryRun: boolean; json: boolean }): {
  cwd: string
  report: Report | undefined
  summary: Summary
} {
  const report = json ? createReport() : undefined
  const summary = report?.summary() ?? createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ` Kubb ${pascalCase(command)} `)) })

  return { cwd: process.cwd(), report, summary }
}

/** The summary of one id: an outcome of its own in a run that prints JSON, and a block of its own after the first id otherwise. */
function summaryOf({
  id,
  index,
  entry,
  summary,
  report,
}: {
  id: string
  index: number
  entry: RegistryEntry | undefined
  summary: Summary
  report: Report | undefined
}): Summary {
  if (report) return report.summary({ id: toShortId(id), package: entry?.artifact.package, version: entry?.artifact.version })

  return index > 0 ? createSummary(process.hrtime()) : summary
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
  report,
  step,
}: {
  command: string
  id: string
  index: number
  entries: Array<RegistryEntry>
  plannedSource: string | undefined
  summary: Summary
  report: Report | undefined
  step: (options: StepOptions) => Promise<StepResult>
}): Promise<StepResult> {
  if (index > 0) logIntro({ title: toShortId(id) })
  const entry = entries.find((candidate) => candidate.id === id)
  const idSummary = summaryOf({ id, index, entry, summary, report })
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
    logError(getErrorMessage(error))
    idSummary(`${pascalCase(command)} failed`, 'failed', [report ? getErrorMessage(error) : '  See the error above'])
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
  report,
  step,
}: {
  command: string
  ids: Array<string>
  entries: Array<RegistryEntry>
  summary: Summary
  /** Set for a run that prints JSON: each id then records its outcome instead of printing it. */
  report?: Report | undefined
  step: (options: StepOptions) => Promise<StepResult>
}): Promise<void> {
  let plannedSource: string | undefined
  for (const [index, id] of ids.entries()) {
    const options = { command, id, index, entries, plannedSource, summary, report, step }
    const result = await runId(options)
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

  return failed && !failed.applied ? failed.reason : undefined
}
