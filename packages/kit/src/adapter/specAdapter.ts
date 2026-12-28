import type { PossiblePromise } from '@internals/utils'
import { ast, type InputNode, type Macro } from '@kubb/ast'
import { Diagnostics } from '@kubb/core'
import type { Adapter, AdapterType, AdapterParseOptions, AdapterParseResult, AdapterSource, AdapterValidateOptions, ExtensionMeta, Harness } from '@kubb/core'
import type { SchemaRule } from '../schema/schemaRules.ts'
import { type AdapterSchemas, createSchemas, type JsonSchemaOptions } from '../schema/schemas.ts'
import { loadCustom, loadDocument } from './bundle.ts'
import { type AdapterDocument, createDocument } from './document.ts'
import { locate } from './sourceLocator.ts'

/**
 * What `parse` of an adapter gets. `schemas` collects the schemas of the tree, from JSON Schemas or from nodes. `waitUntil` keeps the build open for work that runs next to it,
 * such as a check of the spec in a worker. Work that rejects fails the build.
 */
export type AdapterContext<T extends AdapterType = AdapterType> = {
  document: AdapterDocument<T['document']>
  options: T['resolvedOptions']
  schemas: AdapterSchemas
  waitUntil: (work: Promise<void>) => void
}

/**
 * The object passed to `defineExtension` with `kind: 'adapter'`. It returns only the parts of the tree. Kit reads the file or URL, bundles its `$ref`s, finds the line of a
 * problem and caches the result.
 *
 * @experimental It can change in a minor release.
 */
export type AdapterDefinition<T extends AdapterType = AdapterType> = {
  meta: ExtensionMeta<T['name']>
  /**
   * Takes the user's options and returns the resolved options `parse` receives.
   */
  setup?(options: T['options']): T['resolvedOptions']
  /**
   * Tells whether this adapter can read the spec. When it returns `false`, the build stops with `KUBB_INVALID_DOCUMENT`.
   */
  match(value: Record<string, unknown>): boolean
  /**
   * Turns the text of the spec into data. Needed only for a format that is not YAML or JSON, such as GraphQL.
   */
  read?(text: string): unknown
  /**
   * Turns the spec into the version `parse` reads, such as OpenAPI 3.0 into 3.1. It may change `value` in place.
   * Next to `read`, inline data that is not a string is the user's own object, so copy it first.
   */
  upgrade?(value: Record<string, unknown>): PossiblePromise<T['document']>
  /**
   * Tells where the spec keeps its named schemas. `schemas` then finds them.
   */
  jsonSchema?(context: Pick<AdapterContext<T>, 'document' | 'options'>): JsonSchemaOptions
  /**
   * Lists the rules that read what JSON Schema does not have: a keyword the spec adds, or a schema in another form.
   * `schemas` tries them before the JSON Schema rules of Kubb.
   *
   * @example
   * ```ts
   * rules: () => [
   *   {
   *     match: ({ schema }) => 'nullable' in schema,
   *     convert({ schema, next }) {
   *       const node = next()
   *
   *       return schema.nullable === true ? { ...node, nullable: true } : node
   *     },
   *   },
   * ]
   * ```
   */
  rules?(context: Pick<AdapterContext<T>, 'document' | 'options'>): ReadonlyArray<SchemaRule>
  /**
   * Returns the parts of the `InputNode`: `schemas`, `operations` and `meta`. Schemas from `schemas.add` are added to them,
   * except one with the name of a returned schema, so an adapter can replace it.
   */
  parse(context: AdapterContext<T>): PossiblePromise<Partial<Omit<InputNode, 'kind'>>>
  /**
   * Checks the spec for `kubb validate`. Throws on a problem when `throwOnError` is set, and reports it otherwise.
   */
  validate?(context: Pick<AdapterContext<T>, 'document' | 'options'> & Pick<AdapterValidateOptions, 'throwOnError'>): Promise<void>
}

type CacheEntry<TDocument> = { result: Promise<AdapterParseResult<TDocument>>; harness?: Harness }

type LoadOptions = AdapterParseOptions & { source: AdapterSource; sources?: Array<string> }

type SpecAdapterOptions<T extends AdapterType> = {
  definition: AdapterDefinition<T>
  options: T['options'] & { macros?: ReadonlyArray<Macro> }
}

class SpecAdapter<T extends AdapterType> implements Adapter<T> {
  readonly name: T['name']
  readonly meta: ExtensionMeta<T['name']>
  // The user's options before `setup`: Studio and config merging read them back.
  readonly options: SpecAdapterOptions<T>['options']
  readonly macros?: ReadonlyArray<Macro>
  readonly locate?: Adapter['locate']
  document: T['document'] | null = null
  readonly #definition: AdapterDefinition<T>
  readonly #resolvedOptions: T['resolvedOptions']
  readonly #pending: Array<Promise<void>> = []
  readonly #failures: Array<unknown> = []

  // One cache per source: an adapter shared by a `defineConfig` array must parse each config's spec instead of
  // replaying the first one, and a repeat `parse` of the same source must not redo the work.
  readonly #cache = new WeakMap<AdapterSource, CacheEntry<T['document']>>()

  constructor({ definition, options }: SpecAdapterOptions<T>) {
    this.name = definition.meta.name
    this.meta = definition.meta
    this.options = options
    this.macros = options.macros
    // The locator reads YAML and JSON only.
    if (!definition.read) this.locate = locate
    this.#definition = definition
    this.#resolvedOptions = definition.setup ? definition.setup(options) : options
  }

  // Arrow properties, so an adapter that a user spreads or destructures keeps its methods.
  validate = async (input: string, { throwOnError, harness }: AdapterValidateOptions = {}): Promise<void> => {
    const document = await this.#load({ source: { type: 'path', path: input }, harness })
    await this.#definition.validate?.({ document, options: this.#resolvedOptions, throwOnError })
  }

  settle = async (): Promise<void> => {
    // Work can add more work while it runs.
    while (this.#pending.length) await Promise.all(this.#pending.splice(0))

    const failures = this.#failures.splice(0)
    if (failures.length) throw failures[0]
  }

  // Handles a rejection right away: one that waits for `settle` counts as unhandled and stops the process.
  #waitUntil = (work: Promise<void>): void => {
    this.#pending.push(work.catch((error: unknown) => void this.#failures.push(error)))
  }

  parse = async (source: AdapterSource, { signal, harness }: AdapterParseOptions = {}): Promise<AdapterParseResult<T['document']>> => {
    signal?.throwIfAborted()
    const cached = this.#cache.get(source)
    // A parse with another `harness` may read different sources, so it does not reuse the cached one.
    if (cached && cached.harness === harness) return this.#finish(cached.result)

    const result = this.#parse({ source, signal, harness }).catch((error: unknown) => {
      // A canceled parse must not poison the cache: the next call with the same source needs a fresh attempt.
      if (signal?.aborted) this.#cache.delete(source)
      throw error
    })
    this.#cache.set(source, { result, harness })

    return this.#finish(result)
  }

  // Keeps the deprecated `document` on the last parse, a cached one included.
  async #finish(pending: Promise<AdapterParseResult<T['document']>>): Promise<AdapterParseResult<T['document']>> {
    const result = await pending
    this.document = result.document

    return result
  }

  async #parse(options: LoadOptions): Promise<AdapterParseResult<T['document']>> {
    const sources: Array<string> = []
    const document = await this.#load({ ...options, sources })
    options.signal?.throwIfAborted()
    const resolvedOptions = this.#resolvedOptions
    const context = { document, options: resolvedOptions }
    const schemas = createSchemas({
      ...this.#definition.jsonSchema?.(context),
      rules: this.#definition.rules?.(context),
      document: document.value as object,
      options: resolvedOptions,
    })
    const { schemas: returned = [], ...parts } = await this.#definition.parse({ document, options: resolvedOptions, schemas, waitUntil: this.#waitUntil })
    options.signal?.throwIfAborted()
    const names = new Set(returned.map(({ name }) => name))
    const added = schemas.finish().filter(({ name }) => !names.has(name))
    const node = ast.factory.createInput({ ...parts, schemas: [...returned, ...added] })

    return { node, document: document.value, sources }
  }

  async #load({ source, ...options }: LoadOptions): Promise<AdapterDocument<T['document']>> {
    const definition = this.#definition
    const read = definition.read?.bind(definition)
    const value = await (read ? loadCustom(source, { ...options, read }) : loadDocument(source, options))
    if (!value || typeof value !== 'object' || !definition.match(value as Record<string, unknown>)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidDocument,
        severity: 'error',
        message: `The \`${definition.meta.name}\` adapter cannot read the resolved \`input\`.`,
        help: 'Point `input` at a spec in the format of this adapter, and check that the spec declares its version. If you pass an object, pass the spec itself rather than a wrapper such as `{ path }` or `{ data }`.',
        location: { kind: 'config' },
      })
    }

    return createDocument<T['document']>(definition.upgrade ? await definition.upgrade(value as Record<string, unknown>) : value)
  }
}

export function createSpecAdapter<T extends AdapterType>(options: SpecAdapterOptions<T>): Adapter<T> {
  return new SpecAdapter(options)
}
