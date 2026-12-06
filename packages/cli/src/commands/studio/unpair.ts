import { studioCommand } from './studioCommand.ts'

export const command = studioCommand({
  name: 'unpair',
  description: 'Forget the stored Kubb Studio token.',
  examples: 'kubb studio unpair',
  args: {},
  async action() {
    const { stopWorker } = await import('../../runners/studio/background.ts')
    const { clearCredentials } = await import('../../runners/studio/credentials.ts')
    await stopWorker()
    await clearCredentials()
    console.log('Unpaired from Kubb Studio.')
  },
})
