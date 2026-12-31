import type { JSONSchema4, JSONSchema6, JSONSchema7 } from 'json-schema'
import type { OpenAPIV3_1 } from 'openapi-types'

/**
 * Extended OpenAPI 3.0 schema object that includes OpenAPI 3.1 and JSON Schema fields.
 * The parser uses these additional fields to handle newer spec versions.
 *
 * @example
 * ```ts
 * const schema: SchemaObject = {
 *   type: 'string',
 *   const: 'dog',
 *   contentMediaType: 'application/octet-stream',
 * }
 * ```
 */
export type SchemaObject = {
  externalDocs?: unknown
  xml?: unknown
  $schema?: string
  /** JSON Schema definitions that may be referenced from other schema locations. */
  $defs?: Record<string, SchemaObject>
  /** Legacy draft-07 name for `$defs`. */
  definitions?: Record<string, SchemaObject>
  deprecated?: boolean
  example?: unknown
  examples?: Array<unknown>
  nullable?: boolean
  readOnly?: boolean
  writeOnly?: boolean
  discriminator?: DiscriminatorObject
  'x-readme-ref-name'?: string
  /**
   * OAS 3.0 vendor extension: marks a schema as nullable without using `type: ['null', ...]`.
   */
  'x-nullable'?: boolean
  /**
   * OAS 3.1: constrains the schema to a single fixed value (equivalent to a one-item `enum`).
   */
  const?: string | number | boolean | null
  /**
   * OAS 3.1: media type of the schema content. Raw `'application/octet-stream'` content maps to `blob`.
   */
  contentMediaType?: string
  /**
   * OAS 3.1: encoding applied to string content, such as `base64`.
   */
  contentEncoding?: string
  /**
   * OAS 3.1: schema of the decoded value a string with `contentMediaType` holds.
   */
  contentSchema?: SchemaObject | ReferenceObject
  $ref?: string
  /**
   * OAS 3.1: positional tuple items, replacing the multi-item `items` array from OAS 3.0.
   */
  prefixItems?: Array<SchemaObject | ReferenceObject>
  /**
   * JSON Schema: maps regex patterns to sub-schemas for validating additional properties.
   */
  patternProperties?: Record<string, SchemaObject | boolean>
  /**
   * Single-schema form of `items`. Narrowed from the base type to take precedence over the tuple overload.
   *
   * Alongside `prefixItems`, the JSON Schema boolean form applies: `items: false` closes the tuple
   * (no extra elements allowed), while `items: true` is equivalent to an unconstrained rest.
   */
  items?: SchemaObject | ReferenceObject | boolean
  unevaluatedProperties?: SchemaObject | ReferenceObject | boolean
  unevaluatedItems?: SchemaObject | ReferenceObject | boolean
  contains?: SchemaObject | ReferenceObject
  minContains?: number
  maxContains?: number
  if?: SchemaObject | ReferenceObject
  then?: SchemaObject | ReferenceObject
  else?: SchemaObject | ReferenceObject
  dependentRequired?: Record<string, Array<string>>
  dependentSchemas?: Record<string, SchemaObject | ReferenceObject>
  /**
   * Allowed values for this schema.
   */
  enum?: Array<string | number | boolean | null>
} & (Exclude<OpenAPIV3_1.SchemaObject, boolean> | JSONSchema4 | JSONSchema6 | JSONSchema7)

/**
 * Discriminator object for `oneOf`/`anyOf` schemas, with the OpenAPI 3.2 `defaultMapping` fallback schema.
 */
export type DiscriminatorObject = OpenAPIV3_1.DiscriminatorObject & { defaultMapping?: string }

/**
 * OpenAPI reference object pointing to a schema definition via `$ref`.
 */
export type ReferenceObject = OpenAPIV3_1.ReferenceObject

/**
 * How the `discriminator` of a `oneOf` or `anyOf` schema is read.
 * - `'preserve'` keeps each member schema as written and pins the discriminator next to it.
 * - `'propagate'` leaves the members alone, so the caller can write the literal value into each member schema.
 */
export type DiscriminatorMode = 'preserve' | 'propagate'
