import { define, jsonArgs } from 'gunshi'
import { configArg } from '@kubb/core/internal/terminal'

/** The runner is imported when the command runs, so listing `kubb --help` never loads `@kubb/adapter-oas`. */
export const command = define({
  name: 'validate',
  description: 'Check a specification with the configured adapter before generating.',
  examples: ['kubb validate ./openapi.yaml', 'kubb validate https://petstore3.swagger.io/api/v3/openapi.json', 'kubb validate ./openapi.yaml --json'].join(
    '\n',
  ),
  args: {
    ...jsonArgs,
    ...configArg,
    input: {
      type: 'positional',
      description: 'Path or URL to the specification to validate',
      required: true,
    },
  },
  async run({ values }) {
    const { run } = await import('./run-validate.ts')
    // The runner prints the lines for people itself, and nothing with `--json`.
    return { validation: await run({ input: values.input, configPath: values.config, json: values.json }) }
  },
})
