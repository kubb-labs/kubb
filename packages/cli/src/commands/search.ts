import { define } from 'gunshi'

export const command = define({
  name: 'search',
  description: 'Search the Kubb registry for plugins, adapters, and parsers.',
  examples: ['kubb search zod', 'kubb search react query'].join('\n'),
  args: {
    query: {
      type: 'positional',
      description: 'Words to find. Each word must appear in the id, package, name, or description',
      multiple: true,
      required: true,
    },
  },
  async run({ values }) {
    // Imported here, so `kubb --help` does not load the runner.
    const { run } = await import('../runners/search/run.ts')
    await run({ query: values.query.join(' ') })
  },
})
