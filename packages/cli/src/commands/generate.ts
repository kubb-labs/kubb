import { defineWithTypes } from 'gunshi'
import { configArg, dryRunId, type DryRunExtensions, logLevelArg } from './shared.ts'

/**
 * Resolves the effective log level, letting the `--verbose` and `--silent` flags win over `--log-level`.
 */
function resolveLogLevel({ verbose, silent, logLevel }: { verbose: boolean; silent: boolean; logLevel: string }): string {
  if (verbose) return 'verbose'
  if (silent) return 'silent'
  return logLevel
}

export const command = defineWithTypes<{ extensions: DryRunExtensions }>()({
  name: 'generate',
  // The runner prints the mascot itself, so the shared header would print it twice.
  rendering: { header: null },
  description: 'Generate types, clients, hooks, and schemas from an OpenAPI specification.',
  examples: [
    'kubb generate                     # generate from kubb.config.ts',
    'kubb generate ./openapi.yaml      # generate from this spec instead of the config input',
    'kubb generate --config kubb.config.ts',
    'kubb generate --watch             # regenerate whenever the spec changes',
    'kubb generate --dry-run           # preview the run without writing files',
    'kubb generate --check             # exit 1 when the generated files on disk are out of date',
    'kubb generate --reporter json     # print one JSON event per line, for a script or an agent',
    'kubb generate --no-lockfile       # generate without reading or writing kubb-lock.json',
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
    reporter: {
      type: 'enum',
      choices: ['default', 'json', 'github'] as const,
      description: 'default prints for a person, json prints one event per line, github adds workflow annotations',
      default: 'default',
    },
    watch: {
      type: 'boolean',
      description: 'Watch mode: rebuilds when the local input file changes',
      short: 'w',
      default: false,
    },
    check: {
      type: 'boolean',
      description: 'Compare the output with the files on disk without writing. Exits 1 when they are out of date, 2 on a failure',
      default: false,
    },
    force: {
      type: 'boolean',
      description: 'Generate even when kubb-lock.json says the output is up to date',
      default: false,
    },
    lockfile: {
      type: 'boolean',
      description: 'Read and write kubb-lock.json. Pass --no-lockfile to generate without it',
      negatable: true,
      default: true,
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
  async run(ctx) {
    const { values } = ctx
    const logLevel = resolveLogLevel(values)
    const { run } = await import('../runners/generate/run.ts')

    await run({
      input: values.input,
      configPath: values.config,
      logLevel,
      reporter: values.reporter,
      watch: values.watch,
      dryRun: ctx.extensions[dryRunId].enabled,
      check: values.check,
      force: values.force,
      lockfile: values.lockfile,
    })
  },
})
