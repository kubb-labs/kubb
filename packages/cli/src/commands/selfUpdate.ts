import { defineWithTypes } from 'gunshi'
import { dryRunId, type DryRunExtensions } from './shared.ts'

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'self-update',
  description: 'Update the Kubb CLI to the latest version, with the package manager that installed it.',
  examples: ['kubb self-update', 'kubb self-update --dry-run'].join('\n'),
  async run({ extensions }) {
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../runners/selfUpdate/run.ts')
    await run({ dryRun: extensions[dryRunId].enabled })
  },
})
