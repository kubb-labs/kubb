import { define } from 'gunshi'

export const command = define({
  name: 'list',
  description: 'List the projects on this machine that are paired with Kubb Studio, with their background worker.',
  examples: 'kubb studio list',
  async run() {
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../../runners/studio/list.ts')
    await run()
  },
})
