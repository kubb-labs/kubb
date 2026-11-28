import { define } from 'gunshi'
import { command as connectCommand } from './connect.ts'
import { studioCommand } from './studioCommand.ts'

export const command = studioCommand({
  name: 'start',
  description: 'Keep this project connected to Kubb Studio in the background.',
  args: connectCommand.args,
  async action(options) {
    const { startWorker } = await import('../../runners/studio/background.ts')
    const { prepareConnection } = await import('../../runners/studio/run.ts')
    await startWorker(options, () => prepareConnection(options))
  },
})

export const stopCommand = define({
  name: 'stop',
  description: "Stop this project's background connection and keep its pairing.",
  async run() {
    const { migrateLegacyProjectHome } = await import('../../runners/studio/credentials.ts')
    const { stopWorker } = await import('../../runners/studio/background.ts')
    await migrateLegacyProjectHome()
    const stopped = await stopWorker()
    console.log(stopped ? 'Background connection stopped.' : 'No background connection is running.')
  },
})
