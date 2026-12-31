import { studioCommand } from '../studio-command.ts'

export const command = studioCommand({
  name: 'unpair',
  description: 'Forget the stored Kubb Studio token.',
  examples: 'kubb studio unpair',
  args: {},
  async action() {
    const { stopWorker } = await import('../../background.ts')
    const { CredentialStore } = await import('../../credentials.ts')
    await stopWorker()
    const forgotten = await new CredentialStore().clear()
    console.log('Unpaired from Kubb Studio.')
    if (!forgotten) {
      console.log('The system keychain did not answer, so it may still hold the token or the runner key. Run the command again where the keychain is unlocked.')
    }
  },
})
