import { defineWithTypes } from 'gunshi'
import { dryRunId, type DryRunExtensions, yesArg } from './shared.ts'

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
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../runners/update/run.ts')
    const { withCommandRun } = await import('../ui/commandRun.ts')
    await withCommandRun({ command: 'update' }, () => run({ ids: values.ids ?? [], dryRun: extensions[dryRunId].enabled, yes: values.yes }))
  },
})
