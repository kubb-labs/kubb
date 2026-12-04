import { defineWithTypes } from 'gunshi'
import { Diagnostics, type ReporterName } from '@kubb/core'
import { defaultReporterName } from '../utils/env.ts'
import { configArg, dryRunId, type DryRunExtensions, logLevelArg } from './shared.ts'

const REPORTER_NAMES: Array<ReporterName> = ['cli', 'json', 'file', 'html', 'agent']

/**
 * Splits and validates the comma-separated `--reporter` value against the known reporter names.
 */
export function parseReporters(value: string): Array<ReporterName> {
  const names = value
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)

  for (const name of names) {
    if (!REPORTER_NAMES.includes(name as ReporterName)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: `must be one of cli, json, file, html, agent (got "${name}")`,
        help: 'Use one of cli, json, file, html, agent.',
      })
    }
  }

  return names as Array<ReporterName>
}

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
  // The runner plays the animated mascot itself, so the shared header would print it twice.
  rendering: { header: null },
  description: 'Generate types, clients, hooks, and schemas from an OpenAPI specification.',
  examples: [
    'kubb generate                     # generate from kubb.config.ts',
    'kubb generate ./openapi.yaml      # generate from this spec instead of the config input',
    'kubb generate --config kubb.config.ts',
    'kubb generate --watch             # regenerate whenever the spec changes',
    'kubb generate --dry-run           # preview the run without writing files',
    'kubb generate --check             # exit 1 when the generated files on disk are out of date',
    'kubb generate --check --diff      # also print what would change',
    'kubb generate --no-lockfile       # generate without reading or writing kubb-lock.json',
    'kubb generate --reporter html     # write an HTML run report',
    'kubb generate --reporter agent    # plain-text report for an AI agent',
    'kubb studio                       # connect this project to Kubb Studio and generate from the browser',
    'kubb studio --allow-write         # let Studio write the generated files to disk',
    'kubb studio login                 # pair this machine with Studio without connecting',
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
    check: {
      type: 'boolean',
      description: 'Compare the output with the files on disk without writing. Exits 1 when they are out of date, 2 on a failure',
      default: false,
    },
    diff: {
      type: 'boolean',
      description: 'Print a diff for each out-of-date file. Implies --check',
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
    reporter: {
      type: 'custom',
      description:
        'Reporters that render the run: cli, json, file, html, agent. Comma-separated. Defaults to agent when an AI agent runs the command, else cli. Overrides config.reporters',
      metavar: 'cli|json|file|html|agent',
      parse: parseReporters,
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
      watch: values.watch,
      reporters: values.reporter,
      // An AI coding agent gets the `agent` reporter unless it asks for another.
      defaultReporter: defaultReporterName(),
      dryRun: ctx.extensions[dryRunId].enabled,
      // `--diff` alone is a check that also prints the diffs.
      check: values.check || values.diff,
      diff: values.diff,
      force: values.force,
      lockfile: values.lockfile,
    })
  },
})
