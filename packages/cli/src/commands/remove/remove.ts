import { defineWithTypes, jsonArgs } from 'gunshi'
import { configArg } from '@kubb/core/internal/terminal'
import { unattendedDryRun, type DryRunExtensions, yesArg } from '../args.ts'

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'remove',
  description: 'Remove plugins from kubb.config.ts and uninstall their packages.',
  examples: [
    'kubb remove',
    'kubb remove plugin-zod',
    'kubb remove plugin-zod plugin-faker',
    'kubb remove acme/plugin-x --yes',
    'kubb remove plugin-zod --no-uninstall',
    'kubb remove plugin-zod --dry-run',
  ].join('\n'),
  toKebab: true,
  args: {
    ids: {
      type: 'positional',
      description: 'Registry ids: owner/slug, or a slug for an official extension. Picked from the installed ones when omitted',
      multiple: true,
    },
    ...configArg,
    ...yesArg,
    ...jsonArgs,
    uninstall: {
      type: 'boolean',
      description: 'Uninstall the package. Pass --no-uninstall to only edit the config',
      negatable: true,
      default: true,
    },
  },
  async run({ values, extensions }) {
    const dryRun = unattendedDryRun({ values, extensions })
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('./run-remove.ts')

    return {
      removal: await run({ ids: values.ids ?? [], configPath: values.config, yes: values.yes, uninstall: values.uninstall, dryRun, json: values.json }),
    }
  },
})
