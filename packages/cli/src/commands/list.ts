import { define } from 'gunshi'

export const command = define({
  name: 'list',
  description: 'List installed extensions, their versions, and available updates.',
  examples: 'kubb list',
  async run() {
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../runners/list/run.ts')
    await run()
  },
})
