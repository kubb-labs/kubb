import { studioCommand } from '../studio-command.ts'

export const command = studioCommand({
  name: 'stop',
  description: "Stop this project's background connection and keep its pairing.",
  examples: 'kubb studio stop',
  args: {},
  async action() {
    const { stopWorker } = await import('../../background.ts')
    const stopped = await stopWorker()
    console.log(stopped ? 'Background connection stopped.' : 'No background connection is running.')
  },
})
