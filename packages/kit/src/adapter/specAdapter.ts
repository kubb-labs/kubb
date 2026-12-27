import type { PossiblePromise } from '@internals/utils'
import { ast, type InputNode, type Macro } from '@kubb/ast'
import { Diagnostics } from '@kubb/core'
import type {
  Adapter,
  AdapterFactoryOptions,
  AdapterParseOptions,
  AdapterParseResult,
  AdapterSource,
  AdapterValidateOptions,
  ExtensionMeta,
  Harness,
} from '@kubb/core'
import { loadCustom, loadDocument } from './bundle.ts'
import { type AdapterDocument, createDocument } from './document.ts'
import { locate } from './sourceLocator.ts'

/**
 * What `parse` of an adapter gets. `waitUntil` keeps the build open for work that runs next to it, such as a check of the
 * spec in a worker. That work must not reject.
 */
export type AdapterContext<T extends AdapterFactoryOptions = AdapterFactoryOptions> = {
  document: AdapterDocument<T['document']>
  options: T['resolvedOptions']
  waitUntil: (work: Promise<void>) => void
}

/**
 * An adapter that returns only the parts of the tree. Kit reads the file or URL, bundles its `$ref`s, finds the line of a
 * problem and caches the result.
 *
 * @experimental It can change in a minor release.
 */
export type SpecAdapterDefinition<T extends AdapterFactoryOptions = AdapterFactoryOptions> = {
  meta: ExtensionMeta<T['name']>
  build?: never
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
   * Returns the parts of the `InputNode`: `schemas`, `operations` and `meta`.
   */
  parse(context: AdapterContext<T>): PossiblePromise<Partial<Omit<InputNode, 'kind'>>>
  /**
   * Checks the spec for `kubb validate`. Throws on a problem when `throwOnError` is set, and reports it otherwise.
   */
  validate?(context: Pick<AdapterContext<T>, 'document'> & Pick<AdapterValidateOptions, 'throwOnError'>): Promise<void>
}

type CacheEntry<TDocument> = {
  promise: Promise<InputNode>
  sources: Array<string>
  document: TDocument | null
  harness?: Harness
}

type LoadOptions = AdapterParseOptions & { source: AdapterSource; sources?: Array<string> }

type SpecAdapterOptions<T extends AdapterFactoryOptions> = {
  definition: SpecAdapterDefinition<T>
  options: T['resolvedOptions'] & { macros?: ReadonlyArray<Macro> }
}

class SpecAdapter<T extends AdapterFactoryOptions> implements Omit<Adapter<T>, 'name' | 'meta' | 'options'> {
  readonly macros?: ReadonlyArray<Macro>
  readonly locate?: Adapter['locate']
  readonly #definition: SpecAdapterDefinition<T>
  readonly #options: T['resolvedOptions']
  readonly #pending: Array<Promise<void>> = []
  #document: T['document'] | null = null
  #sources: Array<string> = []

  // One cache per source: an adapter shared by a `defineConfig` array must parse each config's spec instead of
  // replaying the first one, and a repeat `parse` of the same source must not redo the work.
  readonly #cache = new WeakMap<AdapterSource, CacheEntry<T['document']>>()

  constructor({ definition, options }: SpecAdapterOptions<T>) {
    this.#definition = definition
    this.#options = options
    this.macros = options.macros
    // The locator reads YAML and JSON only.
    if (!definition.read) this.locate = locate
  }

  /**
   * @deprecated Read `document` from the result of `parse`. It follows the last parse. Removed in Kubb v6.
   */
  get document(): T['document'] | null {
    return this.#document
  }

  /**
   * @deprecated Read `sources` from the result of `parse`. It follows the last parse. Removed in Kubb v6.
   */
  get sources(): Array<string> {
    return this.#sources
  }

  // Arrow properties, so an adapter that a user spreads or destructures keeps its methods.
  validate = async (input: string, { throwOnError, harness }: AdapterValidateOptions = {}): Promise<void> => {
    const document = await this.#load({ source: { type: 'path', path: input }, harness })
    await this.#definition.validate?.({ document, throwOnError })
  }

  settle = async (): Promise<void> => {
    await Promise.all(this.#pending.splice(0))
  }

  /**
   * Returns the AST with the document and the files this call read, so two overlapping parses on one instance each
   * get their own.
   */
  parse = async (source: AdapterSource, options?: AdapterParseOptions): Promise<AdapterParseResult<T['document']>> => {
    const entry = this.#parseOnce(source, options)
    const node = await entry.promise
    return { node, document: entry.document, sources: entry.sources }
  }

  // Starts a parse, or returns the cached one for `source`. The deprecated `document` and `sources` getters follow the last call.
  #parseOnce(source: AdapterSource, { signal, harness }: AdapterParseOptions = {}): CacheEntry<T['document']> {
    signal?.throwIfAborted()
    const cached = this.#cache.get(source)
    // A parse with another `harness` may read different sources, so it does not reuse the cached one.
    if (cached && cached.harness === harness) {
      this.#sources = cached.sources
      this.#document = cached.document
      return cached
    }

    const sources: Array<string> = []
    this.#sources = sources
    const entry = { sources, document: null as T['document'] | null, harness }
    const promise = (async () => {
      const document = await this.#load({ source, sources, harness, signal })
      signal?.throwIfAborted()
      entry.document = document.value
      this.#document = document.value

      return ast.factory.createInput(await this.#definition.parse({ document, options: this.#options, waitUntil: (work) => void this.#pending.push(work) }))
    })().catch((error: unknown) => {
      // A canceled parse must not poison the cache: the next call with the same source needs a fresh attempt.
      if (signal?.aborted) this.#cache.delete(source)
      throw error
    })
    const started = Object.assign(entry, { promise })
    this.#cache.set(source, started)
    return started
  }

  async #load({ source, ...options }: LoadOptions): Promise<AdapterDocument<T['document']>> {
    const { meta, read, match, upgrade } = this.#definition
    const value = await (read ? loadCustom(source, { ...options, read }) : loadDocument(source, options))
    if (!value || typeof value !== 'object' || !match(value as Record<string, unknown>)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidDocument,
        severity: 'error',
        message: `The \`${meta.name}\` adapter cannot read the resolved \`input\`.`,
        help: 'Point `input` at a spec in the format of this adapter, and check that the spec declares its version. If you pass an object, pass the spec itself rather than a wrapper such as `{ path }` or `{ data }`.',
        location: { kind: 'config' },
      })
    }

    return createDocument<T['document']>(upgrade ? await upgrade(value as Record<string, unknown>) : value)
  }
}

export function createSpecAdapter<T extends AdapterFactoryOptions>(options: SpecAdapterOptions<T>): Omit<Adapter<T>, 'name' | 'meta' | 'options'> {
  return new SpecAdapter(options)
}
