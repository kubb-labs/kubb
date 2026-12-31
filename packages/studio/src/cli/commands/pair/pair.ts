import { logLevelArg } from '@kubb/core/internal/terminal'
import { studioConnectionArgs, studioOpenArg } from '../command-args.ts'
import { studioCommand } from '../studio-command.ts'

export const command = studioCommand({
  name: 'pair',
  description: 'Pair this machine with Kubb Studio without connecting.',
  examples: ['kubb studio pair', 'kubb studio pair --url http://localhost:3000'].join('\n'),
  args: { ...studioConnectionArgs, ...studioOpenArg, ...logLevelArg },
  async action(options) {
    const { login, redeemPairing, takePairingCode } = await import('../../pair-machine.ts')
    const pairingCode = takePairingCode()
    await (pairingCode ? redeemPairing(options, { pairingCode }) : login(options))
  },
})
