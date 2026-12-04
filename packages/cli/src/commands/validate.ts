import { define } from 'gunshi'
import { Diagnostics } from '@kubb/core'
import { defaultReporterName } from '../utils/env.ts'
import { configArg } from './shared.ts'

const VALIDATE_REPORTERS = ['cli', 'json', 'agent'] as const

export type ValidateReporter = (typeof VALIDATE_REPORTERS)[number]

function isValidateReporter(value: string): value is ValidateReporter {
  return (VALIDATE_REPORTERS as ReadonlyArray<string>).includes(value)
}

/**
 * Parses the `--reporter` value of `kubb validate`. Accepts `cli`, `json`, or `agent`, and throws for any other name.
 *
 * @example
 * `parseReporter(' json ') // 'json'`
 */
export function parseReporter(value: string): ValidateReporter {
  const name = value.trim()
  if (!isValidateReporter(name)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `must be one of cli, json, agent (got "${name}")`,
      help: 'Use one of cli, json, agent.',
    })
  }
  return name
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
