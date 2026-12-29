import type { InputNode } from '@kubb/ast'
import type { Adapter, AdapterFactory, AdapterParseResult, AdapterType } from './adapter.ts'
import { Diagnostics } from './diagnostics.ts'
import type { ExtensionMeta } from './extension.ts'
import type { Config } from './types.ts'

/**
 * The definition of an adapter before `match` and `parse`.
 *
 * @deprecated Define `match` and `parse` through `defineExtension` from `kubb/kit`. Removed in Kubb v6.
 */
export type AdapterDefinition<T extends AdapterType = AdapterType> = {
  meta: ExtensionMeta<T['name']>
  setup?(options: T['options']): T['resolvedOptions']
  build(options: T['resolvedOptions']): Omit<Adapter<T>, 'name' | 'meta' | 'options'>
}

const warnings = new WeakMap<object, { message: string; help: string }>()

/**
 * Reports `KUBB_DEPRECATED` when the adapter was defined with `build`. Call it once per build.
 */
export function reportBuildForm({ adapter }: Pick<Config, 'adapter'>): void {
  const warning = adapter && warnings.get(adapter)
  if (warning) Diagnostics.report({ code: Diagnostics.code.deprecated, severity: 'warning', ...warning })
}

function updateAdvice({ name, issues }: ExtensionMeta): string {
  return `Update "${name}". If its latest version still warns, report it ${issues ? `at ${issues}` : 'to its maintainers'}.`
}

/**
 * Defines an adapter with `build`.
 *
 * @deprecated Use `defineExtension` with `kind: 'adapter'` from `kubb/kit`. Removed in Kubb v6.
 */
export function createAdapter<T extends AdapterType = AdapterType>({ meta, setup, build }: AdapterDefinition<T>): AdapterFactory<T> {
  const create = (options: T['options'] = {}): Adapter<T> => {
    const built = build(setup ? setup(options) : options)
    const { parse } = built
    // Assigned onto the built object instead of spread, so getters such as `document` stay live.
    const adapter: Adapter<T> = Object.assign(built, {
      name: meta.name,
      meta,
      options,
      async parse(...args: Parameters<Adapter<T>['parse']>): Promise<AdapterParseResult<T['document']>> {
        const result: AdapterParseResult<T['document']> | InputNode = await parse.apply(adapter, args)
        if ('node' in result) return result

        return { node: result, document: adapter.document ?? null, sources: adapter.sources }
      },
    })
    warnings.set(adapter, {
      message: `Adapter "${meta.name}" uses APIs that Kubb v6 removes: \`build\`.`,
      help: `${updateAdvice(meta)} To fix the adapter itself, define \`match\` and \`parse\` instead of \`build\`.`,
    })

    return adapter
  }

  return Object.assign(create, { kind: 'adapter' as const, meta })
}
