import type { FileNode, InputNode } from '@kubb/ast'
import type { Adapter, AdapterFactory, AdapterParseResult, AdapterType } from './adapter.ts'
import { Diagnostics } from './diagnostics.ts'
import type { ExtensionMeta, ExtensionSetup } from './extension.ts'
import type { Config } from './types.ts'
import type { ImportExtension, InlineResult } from './typescript/index.ts'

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

/**
 * A parser from `@kubb/parser-ts`, such as `parserTs()`. Kubb prints TypeScript and TSX itself and reads only its
 * `extension` option.
 *
 * @deprecated Remove `parsers` from the config and move `extension` to `output.extension`. Removed in Kubb v6.
 */
export type Parser = {
  name?: string
  kind?: 'parser'
  options?: { extension?: ImportExtension }
  match?(file: FileNode): boolean
  parse?(file: FileNode): string
}

/**
 * The `parsers` config option. A `Map` is the form older test helpers pass to `FileManager.parse`.
 *
 * @deprecated Use `output.extension`. Removed in Kubb v6.
 */
/**
 * A parser passed to `defineExtension` with `kind: 'parser'`, such as the one `@kubb/parser-ts` 5.45 defines. Kubb no
 * longer calls its `match` or `parse`. A config that lists it in `parsers` reads only its `extension` option.
 *
 * @deprecated Kubb prints TypeScript and TSX itself. Removed in Kubb v6.
 */
export type ParserDefinition<TOptions extends object = object, TResolvedOptions extends object = TOptions> = {
  meta: ExtensionMeta
  setup?: ExtensionSetup<TOptions, TResolvedOptions>
  match?(file: FileNode): boolean
  parse(file: FileNode, context: { options: TResolvedOptions }): string
  print?(...args: Array<never>): string
  copy?(...args: Array<never>): unknown
}

/**
 * The factory `defineExtension` returns for `kind: 'parser'`.
 *
 * @deprecated Kubb prints TypeScript and TSX itself. Removed in Kubb v6.
 */
export type ParserFactory<TOptions extends object = object> = ((options?: TOptions) => Parser & { meta: ExtensionMeta }) & {
  kind: 'parser'
  meta: ExtensionMeta
}

/**
 * A parser's `inline` hook.
 *
 * @deprecated Kubb inlines `.ts` and `.tsx` files itself and no longer calls this hook. Removed in Kubb v6.
 */
export type InlineHook = (files: ReadonlyArray<FileNode>) => InlineResult

/**
 * The definition `defineParser` takes.
 *
 * @deprecated Kubb prints TypeScript and TSX itself. Removed in Kubb v6.
 */
export type ParserBuildDefinition<TOptions extends object = object> = {
  meta: ExtensionMeta
  build(options: TOptions): { extNames?: ReadonlyArray<string>; parse(file: FileNode): string } & Record<string, unknown>
}

/**
 * Defines a parser with `build`. Kubb no longer calls a parser's `match` or `parse` during a build. A config that lists the
 * parser in `parsers` reads only its `extension` option.
 *
 * @deprecated Kubb prints TypeScript and TSX itself. Removed in Kubb v6.
 */
export function defineParser<TOptions extends object = object>({ meta, build }: ParserBuildDefinition<TOptions>): ParserFactory<TOptions> {
  const create = (options: TOptions = {} as TOptions) => {
    const built = build(options)

    return { ...built, name: meta.name, kind: 'parser' as const, meta, options, match: (file: FileNode) => built.extNames?.includes(file.extname) ?? false }
  }

  return Object.assign(create, { kind: 'parser' as const, meta })
}

export type DeprecatedParsers = ReadonlyArray<Parser | (() => Parser)> | ReadonlyMap<string, Parser>

/**
 * Merges the `extension` options of `parsers` in order, so a later parser wins on the same key.
 * Returns `undefined` when no parser sets one.
 */
export function parsersExtension(parsers: DeprecatedParsers | undefined): ImportExtension | undefined {
  const entries = [...(parsers?.values() ?? [])].flatMap((parser) =>
    Object.entries((typeof parser === 'function' ? parser() : parser).options?.extension ?? {}),
  )

  return entries.length ? Object.fromEntries(entries) : undefined
}

/**
 * Reports `KUBB_DEPRECATED` when the config sets `parsers`. Call it once per build.
 */
export function reportParsers({ parsers }: Pick<Config, 'parsers'>): void {
  if (!parsers) return
  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'warning',
    message: '`parsers` is deprecated. Kubb prints TypeScript and TSX itself, and Kubb v6 removes `parsers`.',
    help: "Remove `parsers` and its `@kubb/parser-ts` import from kubb.config.ts. To keep the `extension` option, move it to `output.extension`, such as `output: { extension: { '.ts': '.js' } }`.",
  })
}
