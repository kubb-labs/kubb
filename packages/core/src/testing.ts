import { ast } from '@kubb/ast'
import type { Adapter, AdapterType } from './extension/adapter.ts'
import type { NormalizedPlugin, PluginType } from './extension/plugin.ts'

export { Generation } from './generate/generation.ts'
export { readResolver } from './template/generation-state.ts'

/**
 * Creates a minimal `Adapter` mock for unit tests.
 * `parse` returns an empty `InputNode` by default. Override via `options.parse`.
 */
export function createMockedAdapter<TOptions extends AdapterType = AdapterType>(
  options: {
    name?: TOptions['name'] | undefined
    resolvedOptions?: TOptions['resolvedOptions'] | undefined
    parse?: Adapter<TOptions>['parse'] | undefined
  } = {},
): Adapter<TOptions> {
  const name = options.name ?? 'oas'

  return {
    name,
    meta: { name },
    options: options.resolvedOptions ?? {},
    parse: options.parse ?? (async () => ({ node: ast.factory.createInput() })),
    validate: async () => {},
  }
}

/**
 * Creates a minimal plugin mock for unit tests.
 *
 * @example
 * `const plugin = createMockedPlugin<PluginTs>({ name: '@kubb/plugin-ts', options })`
 */
export function createMockedPlugin<TOptions extends PluginType = PluginType>(params: {
  name: TOptions['name']
  options: TOptions['resolvedOptions']
  dependencies?: Array<string> | undefined
}): NormalizedPlugin<TOptions> {
  return {
    name: params.name,
    meta: { name: params.name },
    // A test passes the options its plugin reads, which need not hold `output`, `exclude` and `override`.
    options: params.options as NormalizedPlugin<TOptions>['options'],
    dependencies: params.dependencies,
  }
}
