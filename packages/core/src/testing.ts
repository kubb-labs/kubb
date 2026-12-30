import { ast } from '@kubb/ast'
import type { Adapter, AdapterType } from './plugin/adapter.ts'
import type { NormalizedPlugin, PluginType } from './plugin/plugin.ts'

export { type BuildContext, createBuildContext, resolve, runPasses, setupPlugins } from './generate/build.ts'
export { readResolver } from './generate/build-state.ts'

/**
 * Creates a minimal `Adapter` mock for unit tests.
 * `parse` returns an empty `InputNode` by default. Override via `options.parse`.
 */
export function createMockedAdapter<TOptions extends AdapterType = AdapterType>(
  options: {
    name?: TOptions['name']
    resolvedOptions?: TOptions['resolvedOptions']
    parse?: Adapter<TOptions>['parse']
  } = {},
): Adapter<TOptions> {
  const name = (options.name ?? 'oas') as TOptions['name']

  return {
    name,
    meta: { name },
    options: (options.resolvedOptions ?? {}) as TOptions['resolvedOptions'],
    parse: options.parse ?? (async () => ({ node: ast.factory.createInput(), document: null })),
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
  dependencies?: Array<string>
}): NormalizedPlugin<TOptions> {
  return {
    name: params.name,
    meta: { name: params.name },
    options: params.options,
    dependencies: params.dependencies,
  } as unknown as NormalizedPlugin<TOptions>
}
