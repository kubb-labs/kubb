import { define } from 'gunshi'
import { command as connectCommand } from './connect.ts'
import { command as pairCommand } from './pair.ts'
import { command as permissionsCommand } from './permissions.ts'
import { command as snapshotCommand } from './snapshot.ts'
import { command as startCommand, stopCommand } from './background.ts'
import { command as statusCommand } from './status.ts'
import { command as unpairCommand } from './unpair.ts'

export const command = define({
  ...connectCommand,
  name: 'studio',
  description: 'Connect this project to Kubb Studio, or manage its pairing and snapshots.',
  examples: [
    'kubb studio',
    'kubb studio --allow-read',
    'kubb studio pair',
    'kubb studio status',
    'kubb studio permissions',
    'kubb studio unpair',
    'kubb studio snapshot',
  ].join('\n'),
  subCommands: {
    start: startCommand,
    stop: stopCommand,
    connect: connectCommand,
    pair: pairCommand,
    unpair: unpairCommand,
    status: statusCommand,
    permissions: permissionsCommand,
    snapshot: snapshotCommand,
    // Older names, kept so existing scripts still run. `internal` leaves them out of the help.
    login: { ...pairCommand, internal: true },
    logout: { ...unpairCommand, internal: true },
  },
})

/**
 * Sends `kubb studio --flag value` to `kubb studio connect`, the same runner. gunshi picks a
 * subcommand from the first token that is not a flag, so `--url http://…` would read the URL as one.
 */
export function routeStudioFlags(args: Array<string>): Array<string> {
  const [name, next] = args
  if (name !== 'studio' || !next?.startsWith('-') || next === '--help' || next === '-h') return args

  return ['studio', 'connect', ...args.slice(1)]
}
