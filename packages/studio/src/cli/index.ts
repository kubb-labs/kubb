import '../global.ts'
import { define } from 'gunshi'
import { command as listCommand } from './commands/list/list.ts'
import { command as pairCommand } from './commands/pair/pair.ts'
import { command as permissionsCommand } from './commands/permissions/permissions.ts'
import { command as pushCommand } from './commands/push/push.ts'
import { command as buildCommand } from './commands/builds/build.ts'
import { command as startCommand, runCommand } from './commands/start/start.ts'
import { command as stopCommand } from './commands/stop/stop.ts'
import { command as unpairCommand } from './commands/unpair/unpair.ts'

/**
 * The `kubb studio` command as `@kubb/cli` receives it. It is a gunshi command, typed by the two
 * fields every command has, so the declarations of this package do not carry gunshi's own types.
 */
export type StudioCommand = { name: string; description: string }

export const command: StudioCommand = define({
  ...runCommand,
  name: 'studio',
  description: 'Connect this project to Kubb Studio, or manage its pairing and builds. Alone, it runs `run`.',
  examples: [
    'kubb studio start',
    'kubb studio run',
    'kubb studio stop',
    'kubb studio pair',
    'kubb studio list',
    'kubb studio permissions',
    'kubb studio unpair',
    'kubb studio build',
    'kubb studio push --runner <runner>',
  ].join('\n'),
  subCommands: {
    start: startCommand,
    run: runCommand,
    stop: stopCommand,
    pair: pairCommand,
    unpair: unpairCommand,
    list: listCommand,
    permissions: permissionsCommand,
    build: buildCommand,
    push: pushCommand,
  },
})

/**
 * Sends `kubb studio --flag value` to `kubb studio run`, the same runner. gunshi picks a
 * subcommand from the first token that is not a flag, so `--url http://…` would read the URL as one.
 */
export function routeStudioFlags(args: Array<string>): Array<string> {
  const [name, next] = args
  if (name !== 'studio' || !next?.startsWith('-') || next === '--help' || next === '-h') return args

  return ['studio', 'run', ...args.slice(1)]
}
