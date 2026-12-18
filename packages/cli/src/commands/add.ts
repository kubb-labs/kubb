import { defineWithTypes } from 'gunshi'
import { configArg, dryRunId, type DryRunExtensions, yesArg } from './shared.ts'

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'add',
  description: 'Find and install plugins, adapters, and parsers from the Kubb registry.',
  examples: [
    'kubb add',
    'kubb add plugin-zod',
    'kubb add plugin-zod plugin-faker',
    'kubb add kubb-labs/plugin-react-query',
    'kubb add acme/plugin-x --yes',
    'kubb add plugin-zod --no-install',
    'kubb add plugin-zod --dry-run',
  ].join('\n'),
  toKebab: true,
  args: {
    ids: {
      type: 'positional',
      description: 'Registry ids: owner/slug, or a slug for an official extension. Picked from a list when omitted',
      multiple: true,
    },
    ...configArg,
    ...yesArg,
    install: {
      type: 'boolean',
      description: 'Install the package. Pass --no-install to only edit the config',
      negatable: true,
      default: true,
    },
  },
  async run({ values, extensions }) {
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../runners/add/run.ts')
    const { withCommandRun } = await import('../ui/commandRun.ts')
    await withCommandRun({ command: 'add' }, () =>
      run({ ids: values.ids ?? [], configPath: values.config, yes: values.yes, install: values.install, dryRun: extensions[dryRunId].enabled }),
    )
  },
})
