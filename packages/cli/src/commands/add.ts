import { defineWithTypes } from 'gunshi'
import { configArg, dryRunId, type DryRunExtensions, yesArg } from './shared.ts'

/** The runner is imported when the command runs, so listing `kubb --help` never loads it. */
export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'add',
  description: 'Find and install plugins, adapters, and parsers from the Kubb registry.',
  examples: [
    'kubb add',
    'kubb add plugin-zod',
    'kubb add kubb-labs/plugin-react-query',
    'kubb add acme/plugin-x --yes',
    'kubb add plugin-zod --no-install',
    'kubb add plugin-zod --dry-run',
  ].join('\n'),
  toKebab: true,
  args: {
    id: {
      type: 'positional',
      description: 'Registry id: owner/slug, or a slug for an official extension. Asked for when omitted',
      required: false,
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
    const { run } = await import('../runners/add/run.ts')
    await run({ id: values.id, configPath: values.config, yes: values.yes, install: values.install, dryRun: extensions[dryRunId].enabled })
  },
})
