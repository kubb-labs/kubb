import { define, jsonArgs } from 'gunshi'

export const command = define({
  name: 'list',
  description: 'List the projects on this machine that are paired with Kubb Studio, with their background worker.',
  examples: ['kubb studio list', 'kubb studio list --json'].join('\n'),
  args: { ...jsonArgs },
  async run({ values }) {
    // Imported here, so `kubb studio --help` does not load the runner.
    const { run } = await import('../list-projects.ts')

    return { projects: await run({ json: values.json }) }
  },
})
