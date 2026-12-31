import { defineWithTypes } from 'gunshi'
import { configArg } from '@kubb/core/internal/terminal'
import { dryRunId, type DryRunExtensions, yesArg } from '../command-args.ts'

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'add',
  description: 'Find and install plugins and adapters from the Kubb registry.',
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
    const { run } = await import('./run-add.ts')
    await run({ ids: values.ids ?? [], configPath: values.config, yes: values.yes, install: values.install, dryRun: extensions[dryRunId].enabled })
  },
})
