import { define } from 'gunshi'
import { command as pairCommand } from './pair.ts'
import { command as permissionsCommand } from './permissions.ts'
import { command as snapshotCommand } from './snapshot.ts'
import { attachCommand, command as startCommand } from './start.ts'
import { command as statusCommand } from './status.ts'
import { command as stopCommand } from './stop.ts'
import { command as unpairCommand } from './unpair.ts'

export const command = define({
  ...attachCommand,
  name: 'studio',
  description: 'Connect this project to Kubb Studio, or manage its pairing and snapshots. Alone, it runs `start --attach`.',
  examples: [
    'kubb studio start',
    'kubb studio start --attach',
    'kubb studio stop',
    'kubb studio pair',
    'kubb studio status',
    'kubb studio permissions',
    'kubb studio unpair',
    'kubb studio snapshot',
  ].join('\n'),
  subCommands: {
    start: startCommand,
    stop: stopCommand,
    pair: pairCommand,
    unpair: unpairCommand,
    status: statusCommand,
    permissions: permissionsCommand,
    snapshot: snapshotCommand,
    // Older names, kept so existing scripts still run. `internal` leaves them out of the help.
    connect: { ...attachCommand, internal: true },
    login: { ...pairCommand, internal: true },
    logout: { ...unpairCommand, internal: true },
  },
})

/**
 * Sends `kubb studio --flag value` to `kubb studio start --attach`, the same runner. gunshi picks a
 * subcommand from the first token that is not a flag, so `--url http://…` would read the URL as one.
 */
export function routeStudioFlags(args: Array<string>): Array<string> {
  const [name, next] = args
  if (name !== 'studio' || !next?.startsWith('-') || next === '--help' || next === '-h') return args

  return ['studio', 'start', '--attach', ...args.slice(1)]
}
