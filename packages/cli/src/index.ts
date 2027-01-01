import { styleText } from 'node:util'
import dryrun from '@gunshi/plugin-dryrun'
import { cli, type Command, isCommandError } from 'gunshi'
import type { Plugin } from 'gunshi/plugin'
import { exitCode, exitCodeOf, isAgent, isDisabled as isTelemetryDisabled, readTelemetrySettings, writeTelemetrySettings } from '@kubb/core/internal/terminal'
import { isKeyOf, keysOf } from '@internals/utils'
import { version } from '../package.json'
import { getBanner, wantsBanner } from './ui/banner.ts'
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

// The subcommand `@gunshi/plugin-completion` adds: `kubb complete <shell>` prints the completion script of a shell.
const COMPLETE_COMMAND = 'complete'

/** Flags that print the root help, which lists every subcommand. */
const HELP_FLAGS = new Set<string>(['--help', '-h'])

/** Flags that print the help or the version and run no command. */
const PRINT_FLAGS = new Set<string>([...HELP_FLAGS, '--version', '-v'])

/** The spellings of the flag that asks for JSON, which owns stdout and stderr. */
const JSON_FLAGS = new Set<string>(['--json', '--json=true'])

/** Flags that short-circuit execution (help and version). The telemetry notice is suppressed for these. */
const QUIET_FLAGS = new Set<string>([...PRINT_FLAGS, ...JSON_FLAGS])

// `--dry-run` comes from a plugin on the commands that take it. The plugin that adds the `complete` subcommand loads
// only for that command and for the root help, which lists it, so other commands start as fast as before.
async function loadPlugins({ name, completion }: { name: string; completion: boolean }): Promise<Array<Plugin>> {
  const plugins: Array<Plugin> = []
  if (DRY_RUN_COMMANDS.has(name)) plugins.push(dryrun({ name: 'dry-run' }))
  if (completion) plugins.push((await import('./commands/complete/complete.ts')).completionPlugin())

  return plugins
}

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
  // `complete` prints the completion script and answers the shell on Tab, which both need every subcommand.
  const wantsCompletion = name === COMPLETE_COMMAND
  const listsCommands = !names.length && argv.some((arg) => HELP_FLAGS.has(arg))
  if (wantsCompletion || listsCommands) names = keysOf(commandLoaders)
  const commands: Record<string, Command> = Object.fromEntries(
    await Promise.all(names.map(async (key) => [key, (await commandLoaders[key]()).command] as const)),
  )
  const isJsonOutput = argv.some((arg) => JSON_FLAGS.has(arg))
  if (name === 'studio') {
    const { loadStudio } = await import('./commands/studio/studio.ts')
    const studio = await loadStudio({ json: isJsonOutput })
    if (!studio) return
    commands.studio = studio.command
  }
  const isQuietFlag = argv.some((arg) => QUIET_FLAGS.has(arg))

  // stderr, so the notice never lands in a stream a script parses. An agent reads stderr too, and the notice is noise there on every run.
  // Once per machine: the notice is stored after it is printed. `kubb telemetry` prints the state itself.
  if (name !== 'telemetry' && !wantsCompletion && !isQuietFlag && !isAgent() && !isTelemetryDisabled() && !readTelemetrySettings().notifiedAt) {
    console.error(
      `${styleText('yellow', 'Notice:')} Kubb collects anonymous telemetry data to help improve the tool. No personal data or file contents are collected. \nTo disable, run ${styleText('cyan', 'kubb telemetry disable')} or set ${styleText('cyan', 'KUBB_DISABLE_TELEMETRY=1')}.\n`,
    )
    writeTelemetrySettings({ notifiedAt: Date.now() })
  }

  // `generate` prints its own update notice.
  const printsOnly = argv.some((arg) => PRINT_FLAGS.has(arg))
  const wantsUpdateNotice = !isJsonOutput && (printsOnly || Object.hasOwn(commandLoaders, name))
  const updateNotice = wantsUpdateNotice ? (await import('./version-check/version-notice.ts')).startVersionNotice({ current: version }) : undefined

  // Every subcommand imports its runner when it runs, so an optional peer such as @kubb/adapter-oas loads only then.
  await cli(argv, generateCommand, {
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
    // The help opens with the description of the command, not with a header.
    renderHeader: null,
    validationErrorExitCode: exitCode.usage,
    plugins: await loadPlugins({ name, completion: wantsCompletion || listsCommands }),
    // The mascot opens only the long-running commands. `ctx.log` prints nothing with `--json`, which owns stdout.
    onBeforeCommand: (ctx) => {
      if (wantsBanner({ commandPath: ctx.commandPath, values: ctx.values })) ctx.log(getBanner(version, ctx.commandPath.join(' ')))
    },
    // Gunshi has printed an argument error and the message of a `CommandError`, and with `--json` every error as JSON.
    // It then leaves the exit code of an error it does not know at 1.
    onErrorCommand: (_ctx, error) => {
      if (!(error instanceof AggregateError) && !isCommandError(error)) process.exitCode = exitCodeOf(error)
    },
  })
    // An error that gunshi did not print rejects, so it is printed here and `bin/kubb.js` gets none.
    .catch((error: unknown) => {
      process.exitCode = exitCodeOf(error)
      console.error(error)
    })
    .finally(() => updateNotice?.print())
}
