import type { PossiblePromise } from '@internals/utils'
import type { InputNode } from '@kubb/ast'
import { defineExtension } from './defineExtension.ts'
import type { ExtensionFactory, ExtensionMeta } from './defineExtension.ts'
import type { DiagnosticLocation } from './diagnostics.ts'

/**
 * Source data handed to an adapter's `parse` function. Mirrors the config
 * input shape with paths resolved to absolute.
 *
 * - `{ type: 'path' }`: single file on disk.
 * - `{ type: 'data' }`: raw string or parsed object provided inline. `root` is the folder that
 *   relative external `$ref`s in it resolve from.
 */
export type AdapterSource = { type: 'path'; path: string } | { type: 'data'; data: string | unknown; root?: string }

/**
 * Options Kubb passes to an adapter's `parse`.
 */
export type AdapterParseOptions = {
  /**
   * Stops the parse and every request it makes.
   */
  signal?: AbortSignal
  /**
   * The only folders a `$ref` may read local files from. Unset, a `$ref` reads any file.
   */
  fileRefs?: Array<string>
  /**
   * The `fetch` the adapter reads a URL input and every `$ref` URL with, such as one from
   * `createPublicFetch` for a host that does not trust the spec. Unset, the adapter uses the global
   * `fetch`, and with `fileRefs` a public-only fetch for `$ref` URLs.
   */
  fetch?: typeof fetch
}

/**
 * Options for an adapter's `validate`.
 */
export type AdapterValidateOptions = {
  /**
   * Throw on the first invalid document instead of reporting a warning.
   */
  throwOnError?: boolean
  /**
   * The only folders a `$ref` may read local files from, as in `parse`.
   */
  fileRefs?: Array<string>
  /**
   * The `fetch` the adapter reads URLs with, as in `parse`.
   */
  fetch?: typeof fetch
}

export type SourceRange = { start: number; end: number }

/**
 * What one `parseWithMeta` call returns: the AST, with the document and the files that same call read.
 * Each call gets its own, so two parses on one adapter instance never see each other's values.
 *
 * @example
 * ```ts
 * const { input, sources } = await adapter.parseWithMeta!({ type: 'path', path: './openapi.yaml' })
 * ```
 */
export type AdapterParseResult<TDocument = unknown> = {
  input: InputNode
  /**
   * The parsed source document.
   */
  document: TDocument | null
  /**
   * The files and URLs this parse read, such as the ones external `$ref`s point at, including any that could not be read.
   * Inline data is not listed. `undefined` when the adapter does not track them.
   */
  sources?: Array<string>
}

/**
 * Generic parameters used by `defineExtension` with `kind: 'adapter'` and the resulting `Adapter` type.
 *
 * - `TName`: unique adapter identifier (`'oas'`, `'asyncapi'`, ...).
 * - `TOptions`: user-facing options accepted by the adapter factory.
 * - `TResolvedOptions`: options after defaults are applied.
 * - `TDocument`: type of the parsed source document.
 */
export type AdapterFactoryOptions<
  TName extends string = string,
  TOptions extends object = object,
  TResolvedOptions extends object = TOptions,
  TDocument = unknown,
> = {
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
 * import { defineConfig } from 'kubb'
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
export type Adapter<TOptions extends AdapterFactoryOptions = AdapterFactoryOptions> = {
  /**
   * Human-readable adapter identifier (e.g. `'oas'`, `'asyncapi'`).
   */
  name: TOptions['name']
  meta?: ExtensionMeta<TOptions['name']>
  /**
   * The options the adapter was created with, before `setup` applied defaults, as a plugin keeps its
   * own. Kubb Studio merges its overrides onto these, so a default derived from another option, such
   * as `emptySchemaType` from `unknownType`, follows a change to it.
   */
  options: TOptions['options']
  /**
   * Parsed source document of the last `parse()` call. `null` before parsing.
   *
   * @deprecated Read `document` from the result of `parseWithMeta`. Two parses on one adapter overwrite this. Removed in Kubb v6.
   */
  document: TOptions['document'] | null
  /**
   * The files and URLs the last `parse()` read, such as the ones external `$ref`s point at, including
   * any that could not be read. Inline data is not listed. A tool that watches files can use the list.
   * `kubb generate --watch` does not read it.
   *
   * @deprecated Read `sources` from the result of `parseWithMeta`. Two parses on one adapter overwrite this. Removed in Kubb v6.
   */
  sources?: Array<string>
  /**
   * Parses like `parse`, and also returns the document and the files this call read. Kubb calls it instead of `parse`
   * when an adapter has it, so the lockfile records the files of the right parse. Without it, Kubb falls back to
   * `document` and `sources` right after `parse`.
   */
  parseWithMeta?: (source: AdapterSource, options?: AdapterParseOptions) => Promise<AdapterParseResult<TOptions['document']>>
  /**
   * Parse the source into a universal `InputNode`.
   *
   * An adapter that renames schemas (e.g. collision handling) must stamp `targetName` on
   * every ref node pointing at a renamed schema, so `ast.ref.getName` and `resolver.imports`
   * resolve a `$ref` to the file that is actually generated. Refs that keep their pointer's
   * last segment need no stamp.
   *
   * With `fileRefs`, a `$ref` may only read local files inside those folders, for a host that does
   * not trust the spec. An empty list allows none. Unset, a `$ref` reads any file. With `fetch`,
   * every URL is read through it instead of the global `fetch`.
   */
  parse: (source: AdapterSource, options?: AdapterParseOptions) => PossiblePromise<InputNode>
  /**
   * Validate the document at the given path or URL. `fileRefs` limits the local files a `$ref` may read, and `fetch`
   * reads the URLs, as in `parse`.
   */
  validate: (input: string, options?: AdapterValidateOptions) => Promise<void>
  /**
   * Waits for work `parse` left running alongside generation, such as spec validation in a worker thread.
   * Kubb awaits it before `kubb:build:end`, inside the build's diagnostics scope. Must not reject.
   */
  settle?: () => Promise<void>
  /**
   * Zero-based UTF-16 offsets of a diagnostic in `source` for a code frame, `end` exclusive; `undefined` when it cannot be found.
   */
  locate?: (source: string, location: DiagnosticLocation) => SourceRange | undefined
}

/**
 * The object passed to `defineExtension` with `kind: 'adapter'`.
 */
export type AdapterDefinition<T extends AdapterFactoryOptions = AdapterFactoryOptions> = {
  meta: ExtensionMeta<T['name']>
  /**
   * Takes the user's options and returns the resolved options, which `build` receives. The adapter exposes the user's options as `options`.
   * Without `setup`, the user's options are the resolved options.
   */
  setup?(options: T['options']): T['resolvedOptions']
  /**
   * Returns the adapter's document and methods for the resolved options.
   */
  build(options: T['resolvedOptions']): Omit<Adapter<T>, 'name' | 'meta' | 'options'>
}

/**
 * The function `defineExtension` returns for an adapter. Call it with user options to get an `Adapter`.
 */
export type AdapterFactory<T extends AdapterFactoryOptions = AdapterFactoryOptions> = ExtensionFactory<'adapter', T['options'], Adapter<T>, T['name']>

/**
 * Defines a custom adapter that translates a spec format into Kubb's universal
 * AST, for example GraphQL, gRPC, or AsyncAPI. The built-in `@kubb/adapter-oas`
 * handles OpenAPI/Swagger documents.
 *
 * Adapters must return an `InputNode` from `parse`. That node is what every
 * plugin in the build consumes.
 *
 * @deprecated Use `defineExtension` with `kind: 'adapter'` instead. Removed in Kubb v6.
 */
export function createAdapter<T extends AdapterFactoryOptions = AdapterFactoryOptions>(definition: AdapterDefinition<T>): AdapterFactory<T> {
  return defineExtension({ kind: 'adapter', ...definition })
}
