import type { AdapterType, ast } from '@kubb/kit'
import type { DiscriminatorMode, ParserOptions } from '@kubb/schema-json'
import type { ContentType, Document } from './model/document.ts'

/**
 * Selects which entry in the spec's `servers` array becomes the base URL and
 * supplies values for its `{variable}` placeholders.
 */
export type ServerOptions = {
  /**
   * Index into the `servers` array from your OpenAPI spec. Most projects pick
   * `0` for the primary server. Omit to leave `baseURL` undefined.
   */
  index?: number
  /**
   * Override values for `{variable}` placeholders in the selected server URL.
   * Variables you do not provide use their `default` value from the spec.
   */
  variables?: Record<string, string>
}

/**
 * Configuration for the OpenAPI adapter: spec validation, content-type selection,
 * server URL resolution, and how schema types are derived.
 *
 * @example
 * ```ts
 * adapterOas({
 *   validate: false,
 *   dateType: 'date',
 *   server: { index: 0, variables: { env: 'prod' } },
 * })
 * ```
 */
export type AdapterOasOptions = {
  /**
   * Check the OpenAPI spec with `@readme/openapi-parser` while generating, and report each problem
   * as a `KUBB_INVALID_SPEC` warning without stopping the build. The check is off by default
   * because it slows down a large spec. Run `kubb validate` to check a spec on its own.
   *
   * @default false
   */
  validate?: boolean
  /**
   * Media type to keep for request bodies and responses. Omit to keep every
   * media type an operation declares.
   */
  contentType?: ContentType
  /**
   * Selects the server entry used to compute the base URL for plugins that need
   * it, and overrides its `{variable}` placeholders. Omit to leave `baseURL`
   * undefined.
   *
   * @example
   * ```ts
   * // spec server: "https://api.{env}.example.com"
   * server: { index: 0, variables: { env: 'prod' } }
   * // → baseURL: "https://api.prod.example.com"
   * ```
   */
  server?: ServerOptions
  /**
   * How the `discriminator` field on `oneOf`/`anyOf` schemas is interpreted.
   * - `'preserve'` child schemas stay exactly as written. The discriminator
   *   narrows types at the call site but child shapes are not modified.
   * - `'propagate'` Kubb pushes the discriminator property as a literal value
   *   into each child schema, so each branch's discriminator field is precisely
   *   typed.
   *
   * @default 'preserve'
   */
  discriminator?: DiscriminatorMode
  /**
   * Where inline enums live.
   * - `'inline'` keeps each enum inline on the property that declares it.
   * - `'root'` lifts every inline enum to a reusable top-level schema named after its context
   *   (e.g. `PetStatusEnum`) and references it everywhere it appears.
   *
   * @default 'inline'
   */
  enums?: 'inline' | 'root'
  /**
   * `'camelcase'` renames path parameters and their `{placeholder}` to camelCase (`{pet-id}` and
   * `{pet_id}` to `petId`). The HTTP request stays the same. Omit to keep the names from the spec.
   */
  pathParamsCasing?: 'camelcase'
  /**
   * Macros that rewrite the parsed schemas and operations before any plugin reads them.
   * Each plugin's own `macros` run after these. Keep them free of state, since a config with `shared` is parsed twice.
   *
   * @default []
   */
  macros?: Array<ast.Macro>
} & Partial<ParserOptions>

type ResolvedOptions = {
  validate: boolean
  contentType: AdapterOasOptions['contentType']
  server: AdapterOasOptions['server']
  discriminator: DiscriminatorMode
  enums: NonNullable<AdapterOasOptions['enums']>
  pathParamsCasing: AdapterOasOptions['pathParamsCasing']
  dateType: NonNullable<AdapterOasOptions['dateType']>
  integerType: NonNullable<AdapterOasOptions['integerType']>
  unknownType: NonNullable<AdapterOasOptions['unknownType']>
  emptySchemaType: NonNullable<AdapterOasOptions['emptySchemaType']>
  enumSuffix: NonNullable<AdapterOasOptions['enumSuffix']>
}

/**
 * `@kubb/core` adapter factory type for the OpenAPI adapter.
 */
export type AdapterOas = AdapterType<'oas', AdapterOasOptions, ResolvedOptions, Document>
