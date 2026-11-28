import { define } from 'gunshi'

/** The runner is imported when the command runs, so listing `kubb --help` never loads it. */
export const command = define({
  name: 'list',
  description: 'List installed extensions, their versions, and available updates.',
  examples: 'kubb list',
  async run() {
    const { run } = await import('../runners/list/run.ts')
    await run()
  },
})
