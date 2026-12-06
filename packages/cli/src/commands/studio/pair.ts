import { command as startCommand } from './start.ts'
import { studioCommand } from './studioCommand.ts'

export const command = studioCommand({
  name: 'pair',
  description: 'Pair this machine with Kubb Studio without connecting.',
  examples: ['kubb studio pair', 'kubb studio pair --url http://localhost:3000'].join('\n'),
  args: startCommand.args,
  async action(options) {
    const { login, redeemPairing, takePairingCode } = await import('../../runners/studio/run.ts')
    const pairingCode = takePairingCode()
    await (pairingCode ? redeemPairing(options, { pairingCode }) : login(options))
  },
})
