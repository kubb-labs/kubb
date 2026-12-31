import { studioCommand } from './studio-command.ts'

export const command = studioCommand({
  name: 'unpair',
  description: 'Forget the stored Kubb Studio token.',
  examples: 'kubb studio unpair',
  args: {},
  async action() {
    const { stopWorker } = await import('../background.ts')
    const { clearCredentials } = await import('../credentials.ts')
    await stopWorker()
    const forgotten = await clearCredentials()
    console.log('Unpaired from Kubb Studio.')
    if (!forgotten) console.log('The system keychain did not answer, so it still holds the token. Run the command again where the keychain is unlocked.')
  },
})
