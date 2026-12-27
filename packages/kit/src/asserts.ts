import { configProblem, INVALID_CONFIG_HELP } from '@internals/utils'
import type { ast } from '@kubb/ast'
import { type Config, Diagnostics, assertPluginOption as coreAssertPluginOption } from '@kubb/core'
import { createInputChecker } from './inputChecker.ts'

const MAX_LISTED_PROBLEMS = 20

/**
 * Throws `KUBB_INVALID_CONFIG` for a config without `output.path`, or with an unknown `output.format` or `output.lint` tool.
 *
 * @example
 * ```ts
 * assertValidConfig({ output: { path: './src/gen', format: 'auto' } })
 * ```
 */
export function assertValidConfig(config: Pick<Config, 'output'>): void {
  const problem = configProblem(config.output)
  if (!problem) return

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidConfig,
    severity: 'error',
    message: problem,
    help: INVALID_CONFIG_HELP,
    location: { kind: 'config' },
  })
}

/**
 * Throws `KUBB_INVALID_INPUT_NODE` with the first 20 problems when an adapter's tree breaks a rule plugins rely on. A build
 * does not run it, so call it in your tests.
 *
 * - Every schema in `schemas` has a `name`, used once.
 * - Every ref points at a schema in `schemas`.
 * - An operation has each parameter once per location, and each response status once.
 * - The tree is plain data without loops, so it can be written as JSON.
 *
 * @example
 * ```ts
 * const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })
 *
 * assertValidInputNode(node)
 * ```
 */
export function assertValidInputNode(input: ast.InputNode): void {
  const problems = createInputChecker(input).findProblems()
  if (!problems.length) return

  const listed = problems.slice(0, MAX_LISTED_PROBLEMS).map((problem) => `- ${problem}`)
  const hidden = problems.length - listed.length

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidInputNode,
    severity: 'error',
    message: ['The adapter returned a tree that plugins cannot rely on:', ...listed, ...(hidden > 0 ? [`- and ${hidden} more`] : [])].join('\n'),
    help: 'Fix the `parse` method of the adapter that returned this `InputNode`.',
  })
}

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS`, listing the allowed values, when `value` is not one of `allowed`.
 *
 * @example
 * ```ts
 * assertPluginOption({ plugin: 'plugin-ts', option: 'syntaxType', value: options.syntaxType, allowed: ['type', 'interface'] })
 * ```
 */
export function assertPluginOption(options: Parameters<typeof coreAssertPluginOption>[0]): void {
  coreAssertPluginOption(options)
}
