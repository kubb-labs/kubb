import { defineWithTypes, jsonArgs } from 'gunshi'
import { assertNoPrompt, dryRunId, type DryRunExtensions, yesArg } from '../args.ts'

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'update',
  description: 'Update installed extensions to the versions the Kubb registry pins.',
  examples: ['kubb update', 'kubb update --dry-run', 'kubb update plugin-zod plugin-ts --yes', 'kubb update --dry-run --json'].join('\n'),
  args: {
    ids: {
      type: 'positional',
      description: 'Registry ids to update, all installed extensions when omitted',
      multiple: true,
    },
    ...yesArg,
    ...jsonArgs,
  },
  async run({ values, extensions }) {
    // Imported here, so `kubb --help` does not load the runner.
    const dryRun = extensions[dryRunId].enabled
    assertNoPrompt({ json: values.json, unattended: values.yes || dryRun, flags: '--yes or --dry-run' })
    const { run } = await import('./run-update.ts')

    return { update: await run({ ids: values.ids ?? [], dryRun, yes: values.yes, json: values.json }) }
  },
})
