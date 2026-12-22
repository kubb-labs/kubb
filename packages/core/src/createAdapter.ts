import type { PossiblePromise } from '@internals/utils'
import type { InputNode, Macro } from '@kubb/ast'
import { defineExtension } from './defineExtension.ts'
import type { ExtensionFactory, ExtensionMeta } from './defineExtension.ts'
import type { DiagnosticLocation } from './diagnostics.ts'
import type { Harness } from './harness/Harness.ts'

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
 * With `harness`, the adapter reads every `$ref` file and every URL through it. Without one, it reads any file and host.
 */
export type AdapterParseOptions = { signal?: AbortSignal; harness?: Harness }

export type AdapterValidateOptions = { throwOnError?: boolean; harness?: Harness }

export type SourceRange = { start: number; end: number }

/**
 * What one `parse` call returns: the AST, the document, and the files and URLs that same call read.
 */
export type AdapterParseResult<TDocument = unknown> = {
  node: InputNode
  document: TDocument | null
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
   * Macros Kubb runs on the node each `parse` returns, so every plugin reads the rewritten tree. They run
   * before each plugin's own macros. Keep them free of state, since a config with `shared` is parsed twice.
   * An adapter that takes a `macros` option returns it here and does not apply it itself.
   */
  macros?: ReadonlyArray<Macro>
  /**
   * Parsed source document of the last `parse()` call. `null` before parsing.
   * @deprecated Return `document` from `parse`. Removed in Kubb v6.
   */
  document: TOptions['document'] | null
  /**
   * The files and URLs the last `parse()` read, such as the ones external `$ref`s point at, including
   * any that could not be read. Inline data is not listed. A tool that watches files can use the list.
   * `kubb generate --watch` does not read it.
   * @deprecated Return `sources` from `parse`. Removed in Kubb v6.
   */
  sources?: Array<string>
  /**
   * Parse the source into a universal `InputNode`, returned with the document and sources of this call, so
   * two overlapping parses on one adapter each keep their own. Kubb still runs an adapter that returns a
   * bare `InputNode`, and then reads the deprecated `document` and `sources` right after the call.
   *
   * An adapter that renames schemas (e.g. collision handling) must stamp `targetName` on
   * every ref node pointing at a renamed schema, so `ast.ref.getName` and `resolver.imports`
   * resolve a `$ref` to the file that is actually generated. Refs that keep their pointer's
   * last segment need no stamp.
   *
   * With `harness`, read every `$ref` file with `harness.read` and every URL with `harness.fetch`, so the
   * security rules of the run apply. Unset, a `$ref` reads any file and host.
   */
  parse: (source: AdapterSource, options?: AdapterParseOptions) => PossiblePromise<AdapterParseResult<TOptions['document']>>
  /**
   * Validate the document at the given path or URL. `harness` works as in `parse`.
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
