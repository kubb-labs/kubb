import { define } from 'gunshi'

export const command = define({
  name: 'stop',
  description: "Stop this project's background connection and keep its pairing.",
  async run() {
    const { stopWorker } = await import('../../runners/studio/background.ts')
    const stopped = await stopWorker()
    console.log(stopped ? 'Background connection stopped.' : 'No background connection is running.')
  },
})
