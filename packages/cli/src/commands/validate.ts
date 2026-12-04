import { define } from 'gunshi'
import { Diagnostics } from '@kubb/core'
import { defaultReporterName } from '../utils/env.ts'
import { configArg } from './shared.ts'

const VALIDATE_REPORTERS = ['cli', 'json', 'agent'] as const

function parseReporter(value: string): (typeof VALIDATE_REPORTERS)[number] {
  const name = value.trim()
  if (!VALIDATE_REPORTERS.includes(name as (typeof VALIDATE_REPORTERS)[number])) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `must be one of cli, json, agent (got "${name}")`,
      help: 'Use one of cli, json, agent.',
    })
  }
  return name as (typeof VALIDATE_REPORTERS)[number]
}

/** The runner is imported when the command runs, so listing `kubb --help` never loads `@kubb/adapter-oas`. */
export const command = define({
  name: 'validate',
  description: 'Check a specification with the configured adapter before generating.',
  examples: [
    'kubb validate ./openapi.yaml',
    'kubb validate https://petstore3.swagger.io/api/v3/openapi.json',
    'kubb validate ./openapi.yaml --reporter json   # print the result as JSON',
  ].join('\n'),
  args: {
    ...configArg,
    input: {
      type: 'positional',
      description: 'Path or URL to the specification to validate',
      required: true,
    },
    reporter: {
      type: 'custom',
      description: 'How to print the result: cli, json, or agent. Defaults to agent when an AI agent runs the command, else cli',
      metavar: 'cli|json|agent',
      parse: parseReporter,
    },
  },
  async run({ values }) {
    const { run } = await import('../runners/validate/run.ts')
    await run({ input: values.input, configPath: values.config, reporter: values.reporter ?? defaultReporterName() })
  },
})
