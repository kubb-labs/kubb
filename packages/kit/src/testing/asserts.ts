import { configProblem } from '@internals/utils'
import type { ast } from '@kubb/ast'
import { type Config, Diagnostics } from '@kubb/core'
import { createTreeChecker } from './tree-checker.ts'

const MAX_LISTED_PROBLEMS = 20

/**
 * Throws `KUBB_INVALID_CONFIG` for a config without `output.path`, with an unknown `output.format` or `output.lint` tool, or with an
 * option that Kubb 6 removed, such as `parsers`.
 *
 * @example
 * ```ts
 * assertValidConfig({ output: { path: './src/gen', format: 'auto' } })
 * ```
 */
export function assertValidConfig(config: Pick<Config, 'output'>): void {
  const problem = configProblem(config)
  if (!problem) return

  throw new Diagnostics.Error({ code: Diagnostics.code.invalidConfig, severity: 'error', ...problem, location: { kind: 'config' } })
}

/**
 * Throws `KUBB_INVALID_TREE` with the first 20 problems when an adapter's tree breaks a rule plugins rely on. A build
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
 * assertTree(node)
 * ```
 */
export function assertTree(input: ast.InputNode): void {
  const problems = createTreeChecker(input).check()
  if (!problems.length) return

  const listed = problems.slice(0, MAX_LISTED_PROBLEMS).map((problem) => `- ${problem}`)
  const hidden = problems.length - listed.length

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidTree,
    severity: 'error',
    message: ['The adapter returned a tree that plugins cannot rely on:', ...listed, ...(hidden > 0 ? [`- and ${hidden} more`] : [])].join('\n'),
    help: 'Fix the `parse` method of the adapter that returned this `InputNode`.',
  })
}

function formatOption(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS`, listing the allowed values, when `value` is not one of `allowed`.
 *
 * @example
 * ```ts
 * assertPluginOption({ plugin: 'plugin-ts', option: 'syntaxType', value: options.syntaxType, allowed: ['type', 'interface'] })
 * ```
 */
export function assertPluginOption({
  plugin,
  option,
  value,
  allowed,
}: {
  plugin: string
  option: string
  value: unknown
  allowed: ReadonlyArray<unknown>
}): void {
  if (allowed.includes(value)) return

  const expected = allowed.map(formatOption).join(', ')
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: `Plugin "${plugin}" option \`${option}\` is ${formatOption(value)}, but it must be one of ${expected}.`,
    help: `Set \`${option}\` to one of ${expected}.`,
    location: { kind: 'config' },
    plugin,
  })
}
