import { define } from 'gunshi'
import { configArg, logLevelArg } from '@internals/shared/cli'

/**
 * Resolves the effective log level, letting the `--verbose` and `--silent` flags win over `--log-level`.
 */
function resolveLogLevel({ verbose, silent, logLevel }: { verbose: boolean; silent: boolean; logLevel: string }): string {
  if (verbose) return 'verbose'
  if (silent) return 'silent'
  return logLevel
}

export const command = define({
  name: 'generate',
  // The runner prints the mascot itself, so the shared header would print it twice.
  rendering: { header: null },
  description: 'Generate types, clients, hooks, and schemas from an OpenAPI specification.',
  examples: [
    'kubb generate                     # generate from kubb.config.ts',
    'kubb generate ./openapi.yaml      # generate from this spec instead of the config input',
    'kubb generate --config kubb.config.ts',
    'kubb generate --watch             # regenerate whenever the spec changes',
    'kubb generate --dry-run           # generate without writing files',
    'kubb studio                       # connect this project to Kubb Studio and generate from the browser',
    'kubb studio --allow-write         # let Studio write the generated files to disk',
    'kubb studio pair                  # pair this machine with Studio without connecting',
  ].join('\n'),
  toKebab: true,
  args: {
    input: {
      type: 'positional',
      required: false,
      description: 'Path to the OpenAPI specification, overriding the config',
    },
    ...configArg,
    ...logLevelArg,
    watch: {
      type: 'boolean',
      description: 'Watch mode: rebuilds when the local input file changes',
      short: 'w',
      default: false,
    },
    dryRun: {
      type: 'boolean',
      description: 'Generate without writing files',
      default: false,
    },
    verbose: {
      type: 'boolean',
      description: 'Override logLevel to verbose',
      default: false,
    },
    silent: {
      type: 'boolean',
      description: 'Override logLevel to silent',
      short: 's',
      default: false,
    },
  },
  async run({ values }) {
    const logLevel = resolveLogLevel(values)
    const { run } = await import('../runners/generate/run.ts')

    await run({ input: values.input, configPath: values.config, logLevel, watch: values.watch, dryRun: values.dryRun })
  },
})
