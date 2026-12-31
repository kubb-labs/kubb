import { define } from 'gunshi'
import { configArg, logLevelArg } from '@kubb/core/internal/terminal'
import { studioConnectionArgs } from '../args.ts'

export const command = define({
  name: 'push',
  description: 'Push an OpenAPI spec to a Kubb Studio runner, which saves it and generates from it.',
  examples: ['kubb studio push --runner <runner>', 'kubb studio push ./openapi.yaml --runner <runner> --entry pets --json'].join('\n'),
  toKebab: true,
  args: {
    input: {
      type: 'positional',
      description: 'Path to the OpenAPI document to push, as JSON or YAML. Defaults to the input of the Kubb config',
      required: false,
    },
    ...configArg,
    ...studioConnectionArgs,
    runner: {
      type: 'string',
      description: 'ID or slug of the connected runner that takes the spec. Defaults to KUBB_RUNNER_ID',
    },
    entry: {
      type: 'string',
      description: "The defineConfig entry on the runner to change and run, by its name or its index. Defaults to the runner's first entry",
    },
    json: {
      type: 'boolean',
      description: 'Print the result as one JSON object instead of a summary',
      default: false,
    },
    ...logLevelArg,
  },
  async run(ctx) {
    const { runner } = await import('../push-spec.ts')
    await runner(ctx)
  },
})
