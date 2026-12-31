import { isRecord, type PossiblePromise } from '@internals/utils'
import { ast, type InputNode, type Macro } from '@kubb/ast'
import { Diagnostics, resolveOptions } from '@kubb/core'
import type {
  Adapter,
  AdapterType,
  AdapterParseOptions,
  AdapterParseResult,
  AdapterSource,
  AdapterValidateOptions,
  ExtensionMeta,
  ExtensionSetup,
} from '@kubb/core'
import { loadCustom, loadDocument } from './bundle.ts'
import { type AdapterDocument, createDocument } from './document.ts'
import { locate } from './source-locator.ts'

/**
 * The `setup` of an adapter. It takes the user's options and returns the resolved ones as `{ options }`, which
 * Kubb merges onto the user's options. Without a return, `parse` receives the user's options.
 */
export type OptionsSetup<TOptions extends object = object, TResolvedOptions extends object = TOptions> = (
  options: TOptions,
) => { options: TResolvedOptions } | void

/**
 * Turns the `setup` of an adapter into the one core runs.
 */
function toCoreSetup({ meta: { name }, setup }: { meta: ExtensionMeta; setup: OptionsSetup | undefined }): ExtensionSetup {
  return (options, ctx) => {
    const returned: unknown = setup?.(options)
    if (returned === undefined || returned === null) return
    if (isRecord(returned) && isRecord(returned.options) && Object.keys(returned).length === 1) return ctx.setOptions(returned.options)

    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `\`setup\` of the adapter "${name}" returned something other than \`{ options }\`.`,
      help: 'Return the resolved options as `{ options }`, or return nothing to keep the options of the user.',
    })
  }
}

/**
 * What `parse` of an adapter gets.
 *
 * @example
 * ```ts
 * function toSchemas({ document }: AdapterContext) {
 *   return document.entries('#/components/messages').map(({ key }) => ast.factory.createSchema({ type: 'object', name: key }))
 * }
 * ```
 */
export type AdapterContext<T extends AdapterType = AdapterType> = {
  document: AdapterDocument<T['document']>
  options: T['resolvedOptions']
}

/**
 * The object passed to `defineExtension` with `kind: 'adapter'`. It returns only the parts of the tree. Kit reads the
 * file or URL, bundles its `$ref`s, finds the line of a problem and caches the result.
 *
 * @experimental It can change in a minor release.
 */
export type AdapterDefinition<T extends AdapterType = AdapterType> = {
  meta: ExtensionMeta<T['name']>
  /**
   * Takes the user's options and returns the resolved options `parse` receives as `{ options }`, merged onto the user's
   * options. Without a return, `parse` receives the user's options.
   */
  setup?: OptionsSetup<T['options'], T['resolvedOptions']> | undefined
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
  validate?(context: Pick<AdapterContext<T>, 'document' | 'options'> & Pick<AdapterValidateOptions, 'throwOnError'>): Promise<void>
}

type LoadOptions = AdapterParseOptions & { source: AdapterSource; sources?: Array<string> | undefined }

type SpecAdapterOptions<T extends AdapterType> = {
  definition: AdapterDefinition<T>
  options: T['options'] & { macros?: ReadonlyArray<Macro> | undefined }
}

class SpecAdapter<T extends AdapterType> implements Adapter<T> {
  readonly name: T['name']
  readonly meta: ExtensionMeta<T['name']>
  // The user's options before `setup`: Studio and config merging read them back.
  readonly options: SpecAdapterOptions<T>['options']
  readonly macros?: ReadonlyArray<Macro> | undefined
  readonly locate?: Adapter['locate'] | undefined
  readonly #definition: AdapterDefinition<T>
  readonly #resolvedOptions: T['resolvedOptions']

  // One cache per source: an adapter shared by a `defineConfig` array must parse each config's spec instead of
  // replaying the first one, and a repeat `parse` of the same source must not redo the work.
  readonly #cache = new WeakMap<AdapterSource, Promise<AdapterParseResult<T['document']>>>()

  constructor({ definition, options }: SpecAdapterOptions<T>) {
    this.name = definition.meta.name
    this.meta = definition.meta
    this.options = options
    this.macros = options.macros
    // The locator reads YAML and JSON only.
    if (!definition.read) this.locate = locate
    this.#definition = definition
    this.#resolvedOptions = resolveOptions({ options, setup: toCoreSetup({ meta: definition.meta, setup: definition.setup }) })
  }

  // Arrow properties, so an adapter that a user spreads or destructures keeps its methods.
  validate = async (input: string, { throwOnError, root }: AdapterValidateOptions = {}): Promise<void> => {
    const document = await this.#load({ source: { type: 'path', path: input, root } })
    await this.#definition.validate?.({ document, options: this.#resolvedOptions, throwOnError })
  }

  parse = async (source: AdapterSource, { signal }: AdapterParseOptions = {}): Promise<AdapterParseResult<T['document']>> => {
    signal?.throwIfAborted()
    const cached = this.#cache.get(source)
    if (cached) return cached

    const result = this.#parseOnce({ source, signal })
    this.#cache.set(source, result)

    return result
  }

  async #parseOnce(options: LoadOptions): Promise<AdapterParseResult<T['document']>> {
    try {
      return await this.#parse(options)
    } catch (error) {
      // A canceled parse must not poison the cache: the next call with the same source needs a fresh attempt.
      if (options.signal?.aborted) this.#cache.delete(options.source)
      throw error
    }
  }

  async #parse(options: LoadOptions): Promise<AdapterParseResult<T['document']>> {
    const sources: Array<string> = []
    const document = await this.#load({ ...options, sources })
    options.signal?.throwIfAborted()
    const parts = await this.#definition.parse({ document, options: this.#resolvedOptions })
    options.signal?.throwIfAborted()

    return { node: ast.factory.createInput(parts), document: document.value, sources }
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
