import { defineWithTypes } from 'gunshi'
import { dryRunId, type DryRunExtensions, yesArg } from './shared.ts'

/** The runner is imported when the command runs, so listing `kubb --help` never loads it. */
export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'update',
  description: 'Update installed extensions, regenerate, and summarize file changes.',
  examples: ['kubb update', 'kubb update --dry-run', 'kubb update plugin-zod plugin-ts --yes'].join('\n'),
  args: {
    ids: {
      type: 'positional',
      description: 'Registry ids to update, all installed extensions when omitted',
      multiple: true,
    },
    ...yesArg,
  },
  async run({ values, extensions }) {
    const { run } = await import('../runners/update/run.ts')
    await run({ ids: values.ids ?? [], dryRun: extensions[dryRunId].enabled, yes: values.yes })
  },
})
