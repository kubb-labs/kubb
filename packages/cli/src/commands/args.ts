import { CommandError } from 'gunshi'
import { exitCode } from '@kubb/core/internal/terminal'
import { pluginId as dryRunId } from '@gunshi/plugin-dryrun'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'

export { dryRunId }

/** Extension shape gunshi's command context carries with `@gunshi/plugin-dryrun`; the `extensions` type parameter of `defineWithTypes`. */
export type DryRunExtensions = {
  [dryRunId]: DryRunExtension
}

export const yesArg = {
  yes: {
    type: 'boolean',
    description: 'Skip the confirmation',
    short: 'y',
    default: false,
  },
} as const

/**
 * Reads `--dry-run` for a command that asks before it changes something, and refuses `--json` without `--yes` or
 * `--dry-run`.
 */
export function unattendedDryRun({ values, extensions }: { values: { yes: boolean; json?: boolean | undefined }; extensions: DryRunExtensions }): boolean {
  const dryRun = extensions[dryRunId].enabled
  assertNoPrompt({ json: values.json, unattended: values.yes || dryRun, flags: '--yes or --dry-run' })

  return dryRun
}

/**
 * Refuses `--json` on a run that would stop to ask something: a prompt would break the JSON on stdout, and a script
 * cannot answer it.
 */
export function assertNoPrompt({ json, unattended, flags }: { json: boolean | undefined; unattended: boolean; flags: string }): void {
  if (!json || unattended) return

  throw new CommandError(`Pass ${flags} with --json, since a run that prints JSON cannot ask for confirmation.`, {
    code: 'confirmation_required',
    exitCode: exitCode.usage,
  })
}
