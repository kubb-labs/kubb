import path from 'node:path'
import process from 'node:process'
import { findConfigFile } from '@kubb/core/internal'
import { canUseTTY } from '@kubb/core/internal/terminal'
import { Diagnostics } from '@kubb/core'
import { studioCommand } from '../studio-command.ts'

export const command = studioCommand({
  name: 'permissions',
  description: 'Change what Kubb Studio may do in this project.',
  examples: 'kubb studio permissions',
  args: {},
  async action(options) {
    const { CredentialStore } = await import('../../credentials.ts')
    const { resolvePermissions } = await import('../../resolve-permissions.ts')

    const credentials = await new CredentialStore().read()
    if (!credentials) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.studioNotPaired,
        severity: 'error',
        message: 'This project is not paired with Kubb Studio. Run `kubb studio start` or `kubb studio pair` first.',
      })
    }
    if (!canUseTTY()) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: 'Changing permissions needs an interactive terminal.',
        help: 'Run `kubb studio permissions` in a terminal, not in CI or a pipe.',
      })
    }

    const configFile = findConfigFile()
    await resolvePermissions(options, credentials, { configPath: configFile && path.relative(process.cwd(), configFile), edit: true })
    console.log(
      'Permissions saved. A running connection keeps the old ones until you restart it: run `kubb studio stop`, then `kubb studio start` (or press Ctrl+C in an attached one and start it again). Keep `--url` and `--config`, and leave out the `--allow-*` flag of any permission you turned off, since a flag grants it anyway.',
    )
  },
})
