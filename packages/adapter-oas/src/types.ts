import type { AdapterType, ast } from '@kubb/kit'
import type { JsonSchema } from './jsonSchema.ts'
import type { SchemaOptions } from './parserOptions.ts'
import type { OpenAPIV3_1 } from 'openapi-types'

/**
 * Discriminator object for `oneOf`/`anyOf` schemas, with the OpenAPI 3.2 `defaultMapping` fallback schema.
 */
export type DiscriminatorObject = {
  propertyName: string
  /**
   * The schema of each property value, as a `$ref` or the name of a schema.
   */
  mapping?: Record<string, string>
  /**
   * The schema for a value that `mapping` does not list.
   */
  defaultMapping?: string
}

/**
 * A JSON Schema with the keywords that OpenAPI adds to it.
 */
export type SchemaObject = JsonSchema<{
  discriminator?: DiscriminatorObject
  example?: unknown
  externalDocs?: unknown
  nullable?: boolean
  xml?: unknown
  /**
   * Vendor extension that marks a schema as nullable without `type: ['null', ...]`.
   */
  'x-nullable'?: boolean
  'x-readme-ref-name'?: string
}>

/**
 * Media type used to pick a schema from an operation's request or response.
 *
 * @example
 * ```ts
 * const ct: ContentType = 'application/vnd.api+json'
 * ```
 */
export type ContentType = 'application/json' | (string & {})

/**
 * Normalized OpenAPI document after parsing.
 */
export type Document = OpenAPIV3_1.Document & Record<string, unknown>

/**
 * Single operation object (the `get`/`post`/… entry on a path item) plus any vendor extensions.
 */
export type OperationObject = OpenAPIV3_1.OperationObject & Record<string, unknown>

/**
 * Path item object holding the operations and shared parameters for a single URL path, plus the
 * OpenAPI 3.2 `additionalOperations` map for HTTP methods outside the fixed fields.
 */
export type PathItemObject = OpenAPIV3_1.PathItemObject & { additionalOperations?: Record<string, OperationObject> }

/**
 * OpenAPI reference object pointing to a schema definition via `$ref`.
 */
export type ReferenceObject = OpenAPIV3_1.ReferenceObject

export type ResponseObject = Omit<OpenAPIV3_1.ResponseObject, 'description'> & { description?: string; summary?: string }

/**
 * How one part of a multipart body is serialized, with the OpenAPI 3.2 nested `encoding`, `prefixEncoding` and `itemEncoding`.
 */
export type EncodingObject = Omit<OpenAPIV3_1.EncodingObject, 'style'> & {
  style?: string
  encoding?: Record<string, EncodingObject>
  prefixEncoding?: Array<EncodingObject>
  itemEncoding?: EncodingObject
}

export type MediaTypeObject = Omit<OpenAPIV3_1.MediaTypeObject, 'encoding'> &
  Pick<EncodingObject, 'encoding' | 'prefixEncoding' | 'itemEncoding'> & { itemSchema?: SchemaObject | ReferenceObject }

export type ExampleObject = OpenAPIV3_1.ExampleObject & { dataValue?: unknown; serializedValue?: string }

/**
 * OpenAPI parameter object, narrowed so `in` is always one of the valid locations.
 */
export type ParameterObject = {
  in: 'cookie' | 'header' | 'path' | 'query' | 'querystring'
} & OpenAPIV3_1.ParameterObject

export type SecuritySchemeObject = {
  type?: string
  description?: string
  scheme?: string
  bearerFormat?: string
  in?: string
  name?: string
  flows?: Record<string, Record<string, unknown>>
  oauth2MetadataUrl?: string
  openIdConnectUrl?: string
  deprecated?: boolean
}

export type TagObject = OpenAPIV3_1.TagObject & { summary?: string; parent?: string; kind?: string }

/**
 * OpenAPI server object describing a base URL and its `{variable}` substitutions, with the OpenAPI 3.2 `name`.
 */
export type ServerObject = OpenAPIV3_1.ServerObject & { name?: string }

/**
 * One `{variable}` of a server URL. `default` can be a number, as in `default: 8443`.
 */
export type ServerVariableObject = OpenAPIV3_1.ServerVariableObject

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
  discriminator?: 'preserve' | 'propagate'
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
} & Partial<SchemaOptions>

type ResolvedOptions = {
  validate: boolean
  contentType: AdapterOasOptions['contentType']
  server: AdapterOasOptions['server']
  discriminator: NonNullable<AdapterOasOptions['discriminator']>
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

/**
 * @deprecated Use `AdapterOas['resolvedOptions']`. Removed in Kubb v6.
 */
export type AdapterOasResolvedOptions = AdapterOas['resolvedOptions']
