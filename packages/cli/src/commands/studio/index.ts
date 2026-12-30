import { define } from 'gunshi'
import { studioDiagnostics } from '@internals/shared'
import { Diagnostics } from '@kubb/core'
import { command as listCommand } from './list.ts'
import { command as pairCommand } from './pair.ts'
import { command as permissionsCommand } from './permissions.ts'
import { command as pushCommand } from './push.ts'
import { command as buildCommand } from './build.ts'
import { command as startCommand, runCommand } from './start.ts'
import { command as stopCommand } from './stop.ts'
import { command as unpairCommand } from './unpair.ts'

// Every `kubb studio` command loads this file, so the errors they print explain the Studio codes.
Diagnostics.register(studioDiagnostics)

export const command = define({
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
