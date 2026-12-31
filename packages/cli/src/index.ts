import { styleText } from 'node:util'
import dryrun from '@gunshi/plugin-dryrun'
import { cli, type Command } from 'gunshi'
import { exitCode, exitCodeOf, isAgent, isDisabled as isTelemetryDisabled, readTelemetrySettings, writeTelemetrySettings } from '@internals/shared/cli'
import { isKeyOf } from '@internals/utils'
import { version } from '../package.json'
import { getBanner, wantsMascot } from './ui/mascot.ts'
import { command as generateCommand } from './commands/generate/generate.ts'

/** The subcommands besides `generate`, imported only when the run needs them, so `kubb generate` never loads their code. */
const commandLoaders = {
  init: () => import('./commands/init/init.ts'),
  validate: () => import('./commands/validate/validate.ts'),
  studio: () => import('./commands/studio/studio.ts'),
  add: () => import('./commands/add/add.ts'),
  update: () => import('./commands/update/update.ts'),
  remove: () => import('./commands/remove/remove.ts'),
  telemetry: () => import('./commands/telemetry/telemetry.ts'),
} as const

type CommandName = keyof typeof commandLoaders

/** The commands that get `--dry-run` from the plugin. `generate` has its own, and any other command refuses the flag instead of running for real. */
const DRY_RUN_COMMANDS = new Set<string>(['add', 'init', 'remove', 'update'] satisfies Array<CommandName>)

/** Flags that print the root help, which lists every subcommand. */
const HELP_FLAGS = new Set<string>(['--help', '-h'])

/** Flags that print the help or the version and run no command. */
const PRINT_FLAGS = new Set<string>([...HELP_FLAGS, '--version', '-v'])

/** Flags that short-circuit execution (help and version). The telemetry notice is suppressed for these. */
const QUIET_FLAGS = new Set<string>([...PRINT_FLAGS, '--json'])

/**
 * Entry point for the `kubb` CLI. Prints the telemetry notice once per machine unless telemetry is disabled, a quiet
 * flag is passed, or an AI coding agent runs it, then runs the given command, or `generate` when none is given.
 */
export async function run(argv: Array<string> = process.argv.slice(2)): Promise<void> {
  // gunshi reads the command from the first argument that is not a flag, so `kubb -s add` runs `add`.
  const name = argv.find((arg) => !arg.startsWith('-')) ?? ''
  // The named subcommand alone; every one for the root help; none otherwise, since an unknown first argument falls back to `generate`.
  let names: Array<CommandName> = []
  if (isKeyOf(commandLoaders, name)) names = [name]
  if (!names.length && argv.some((arg) => HELP_FLAGS.has(arg))) names = Object.keys(commandLoaders) as Array<CommandName>
  const commands: Record<string, Command> = Object.fromEntries(
    await Promise.all(names.map(async (key) => [key, (await commandLoaders[key]()).command] as const)),
  )
  let args = argv
  if (name === 'studio') {
    const { loadStudio } = await import('./commands/studio/studio.ts')
    const studio = await loadStudio()
    if (!studio) return
    commands.studio = studio.command
    args = studio.routeStudioFlags(argv)
  }
  const isQuietFlag = args.some((arg) => QUIET_FLAGS.has(arg))
  // `--json` owns stdout, so the header must not land there.
  const isJsonOutput = args.includes('--json')

  // stderr, so the notice never lands in a stream a script parses. An agent reads stderr too, and the notice is noise there on every run.
  // Once per machine: the notice is stored after it is printed. `kubb telemetry` prints the state itself.
  if (name !== 'telemetry' && !isQuietFlag && !isAgent() && !isTelemetryDisabled() && !readTelemetrySettings().notifiedAt) {
    console.error(
      `${styleText('yellow', 'Notice:')} Kubb collects anonymous telemetry data to help improve the tool. No personal data or file contents are collected. \nTo disable, run ${styleText('cyan', 'kubb telemetry disable')} or set ${styleText('cyan', 'KUBB_DISABLE_TELEMETRY=1')}.\n`,
    )
    writeTelemetrySettings({ notifiedAt: Date.now() })
  }

  // `generate` prints its own update notice.
  const printsOnly = args.some((arg) => PRINT_FLAGS.has(arg))
  const wantsUpdateNotice = !isJsonOutput && (printsOnly || Object.hasOwn(commandLoaders, name))
  const updateNotice = wantsUpdateNotice ? (await import('./version-check/update-notice.ts')).startUpdateNotice({ current: version }) : undefined

  // gunshi rethrows the error after `onErrorCommand`, which already printed it, so `bin/kubb.js` must not print it again.
  let printedError: unknown
  // Every subcommand imports its runner when it runs, so an optional peer such as @kubb/adapter-oas loads only then.
  await cli(args, generateCommand, {
    name: 'kubb',
    version,
    // Not `generateCommand.description`: gunshi prints this on every subcommand's help too, so
    // `kubb studio --help` would open with a paragraph about generating types.
    description: 'Generate code from an OpenAPI specification, manage Kubb extensions, or connect the project to Kubb Studio.',
    subCommands: {
      generate: generateCommand,
      ...commands,
    },
    fallbackToEntry: true,
    // The mascot opens only the long-running commands; `generate` turns this off and plays its animated banner instead.
    renderHeader: isJsonOutput
      ? null
      : async (ctx) => {
          if (!wantsMascot({ commandPath: ctx.commandPath, values: ctx.values })) return ''

          // Gunshi adds a blank line after returned headers; the first prompt already supplies its guide.
          ctx.log(getBanner(version, ctx.commandPath.join(' ') || 'generate'))
          return ''
        },
    strict: true,
    plugins: DRY_RUN_COMMANDS.has(name) ? [dryrun({ name: 'dry-run' })] : [],
    onErrorCommand: async (_ctx, error) => {
      printedError = error
      // Gunshi already printed each argument error, so the stack trace adds nothing.
      if (error instanceof AggregateError) {
        process.exitCode = exitCode.usage
        console.error('Run the command with --help to see its arguments.')
        return
      }
      process.exitCode = exitCodeOf(error)
      console.error(error)
    },
  })
    .catch((error: unknown) => {
      if (error !== printedError) throw error
    })
    .finally(() => updateNotice?.print())
}
