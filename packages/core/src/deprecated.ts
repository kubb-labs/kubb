import type { FileNode, InputNode } from '@kubb/ast'
import type { Adapter, AdapterFactory, AdapterParseResult, AdapterType } from './adapter.ts'
import { Diagnostics } from './diagnostics.ts'
import type { ExtensionMeta } from './extension.ts'
import type { Parser, ParserFactory } from './parser.ts'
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

/**
 * The definition of a parser before `match` and `parse`.
 *
 * @deprecated Put `match`, `parse` and `print` on the definition. Removed in Kubb v6.
 */
export type ParserBuildDefinition<TOptions extends object = object, TMeta extends object = object, TNode = unknown> = {
  meta: ExtensionMeta
  build(options: TOptions): Omit<Parser<TMeta, TNode>, 'name' | 'meta' | 'options' | 'match'> & { extNames: Array<FileNode['extname']> | undefined }
}

const warnings = new WeakMap<object, { message: string; help: string }>()

/**
 * Reports `KUBB_DEPRECATED` for each adapter or parser that was defined with `build`. Call it once per build.
 */
export function reportBuildForm({ adapter, parsers }: Pick<Config, 'adapter' | 'parsers'>): void {
  for (const extension of [adapter, ...parsers]) {
    const warning = extension && warnings.get(extension)
    if (warning) Diagnostics.report({ code: Diagnostics.code.deprecated, severity: 'warning', ...warning })
  }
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

/**
 * Defines a parser with `build`.
 *
 * @deprecated Use `defineExtension` with `kind: 'parser'`. Removed in Kubb v6.
 */
export function defineParser<TOptions extends object = object, TMeta extends object = object, TNode = unknown>({
  meta,
  build,
}: ParserBuildDefinition<TOptions, TMeta, TNode>): ParserFactory<TOptions, TMeta, TNode> {
  const create = (options: TOptions = {} as TOptions): Parser<TMeta, TNode, TOptions> => {
    const built = build(options)
    const parser: Parser<TMeta, TNode, TOptions> = {
      ...built,
      name: meta.name,
      meta,
      options,
      match: (file) => built.extNames?.includes(file.extname) ?? false,
    }
    warnings.set(parser, {
      message: `Parser "${meta.name}" uses APIs that Kubb v6 removes: \`build\`, \`extNames\`.`,
      help: `${updateAdvice(meta)} To fix the parser itself, move what \`build\` returns to the definition, and replace \`extNames\` with \`match\`.`,
    })

    return parser
  }

  return Object.assign(create, { kind: 'parser' as const, meta })
}
