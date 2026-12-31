import type { PossiblePromise } from '@internals/utils'
import type { InputNode, Macro } from '@kubb/ast'
import type { ExtensionFactory, ExtensionMeta } from './extension.ts'
import type { DiagnosticLocation } from '../diagnostics/diagnostics.ts'

/**
 * Source data handed to an adapter's `parse` function. Mirrors the config
 * input shape with paths resolved to absolute.
 *
 * - `{ type: 'path' }`: single file on disk, or a URL. With `root`, the folder of a git checkout, a `$ref` to a local
 *   file outside it is refused.
 * - `{ type: 'data' }`: raw string or parsed object provided inline. `root` is the folder that
 *   relative external `$ref`s in it resolve from.
 *
 * @example
 * ```ts
 * adapter.parse({ type: 'path', path: '/repo/openapi.yaml' })
 * adapter.parse({ type: 'data', data: { openapi: '3.1.0' }, root: '/repo' })
 * ```
 */
export type AdapterSource = { type: 'path'; path: string; root?: string | undefined } | { type: 'data'; data: unknown; root?: string | undefined }

/**
 * What `adapter.parse` takes besides the source. `signal` stops it when the generation is canceled.
 */
export type AdapterParseOptions = { signal?: AbortSignal | undefined }

/**
 * What `adapter.validate` takes besides the input. With `throwOnError`, it throws on a problem instead of reporting it.
 * `root` is the folder a relative path in the input starts from.
 */
export type AdapterValidateOptions = { throwOnError?: boolean | undefined; root?: string | undefined }

export type SourceRange = { start: number; end: number }

/**
 * What one `parse` call returns: the AST, the document, and the files and URLs that same call read.
 */
export type AdapterParseResult<TDocument = unknown> = {
  node: InputNode
  /** The source document, left out by an adapter that has none. */
  document?: TDocument | undefined
  sources?: Array<string> | undefined
}

/**
 * Generic parameters used by `defineExtension` with `kind: 'adapter'` and the resulting `Adapter` type.
 *
 * - `TName`: unique adapter identifier (`'oas'`, `'asyncapi'`, ...).
 * - `TOptions`: user-facing options accepted by the adapter factory.
 * - `TResolvedOptions`: options after defaults are applied.
 * - `TDocument`: type of the parsed source document.
 *
 * @example
 * ```ts
 * type AdapterEvents = AdapterType<'events', { prefix?: string }, { prefix: string }, { asyncapi: string }>
 * ```
 */
export type AdapterType<TName extends string = string, TOptions extends object = object, TResolvedOptions extends object = TOptions, TDocument = unknown> = {
  name: TName
  options: TOptions
  resolvedOptions: TResolvedOptions
  document: TDocument
}

/**
 * Converts input files or inline data into Kubb's universal AST `InputNode`.
 *
 * Adapters live between the spec format and the plugins. The built-in
 * `@kubb/adapter-oas` handles OpenAPI 2.0, 3.0, and 3.1. A custom adapter can
 * support GraphQL, gRPC, or another schema language.
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb/config'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { pluginTs } from '@kubb/plugin-ts'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas(),
 *   plugins: [pluginTs()],
 * })
 * ```
 */
export type Adapter<TOptions extends AdapterType = AdapterType> = {
  /**
   * Human-readable adapter identifier (e.g. `'oas'`, `'asyncapi'`).
   */
  name: TOptions['name']
  meta: ExtensionMeta<TOptions['name']>
  /**
   * The options the adapter was created with, before `setup` applied defaults, as a plugin keeps its
   * own. Kubb Studio merges its overrides onto these, so a default derived from another option, such
   * as `emptySchemaType` from `unknownType`, follows a change to it.
   */
  options: TOptions['options']
  /**
   * Macros Kubb runs on the node each `parse` returns, so every plugin reads the rewritten tree. They run
   * before each plugin's own macros. Keep them free of state, since a config with `shared` is parsed twice.
   * An adapter that takes a `macros` option returns it here and does not apply it itself.
   */
  macros?: ReadonlyArray<Macro> | undefined
  /**
   * Parse the source into a universal `InputNode`, returned with the document and sources of this call, so
   * two overlapping parses on one adapter each keep their own.
   *
   * An adapter that renames schemas (e.g. collision handling) must stamp `targetName` on
   * every ref node pointing at a renamed schema, so `ast.ref.getName` and the generated imports
   * resolve a `$ref` to the file that is actually generated. Refs that keep their pointer's
   * last segment need no stamp.
   */
  parse: (source: AdapterSource, options?: AdapterParseOptions) => PossiblePromise<AdapterParseResult<TOptions['document']>>
  /**
   * Validate the document at the given path or URL. `root` works as in a {@link AdapterSource}.
   */
  validate: (input: string, options?: AdapterValidateOptions) => Promise<void>
  /**
   * Waits for work `parse` left running alongside generation, such as spec validation in a worker thread.
   * Kubb awaits it after it wrote the files, inside the build's diagnostics scope. A rejection fails the build.
   */
  settle?: (() => Promise<void>) | undefined
  /**
   * Zero-based UTF-16 offsets of a diagnostic in `source` for a code frame, `end` exclusive; `undefined` when it cannot be found.
   */
  locate?: ((source: string, location: DiagnosticLocation) => SourceRange | undefined) | undefined
}

/**
 * The function `defineExtension` returns for an adapter. Call it with user options to get an `Adapter`.
 */
export type AdapterFactory<T extends AdapterType = AdapterType> = ExtensionFactory<'adapter', T['options'], Adapter<T>, T['name']>
