import type { JSONSchema4, JSONSchema6, JSONSchema7 } from 'json-schema'

/**
 * A JSON Schema. `TKeywords` holds the keywords a spec adds to it, at every level.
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
export type SchemaObject<TKeywords extends object = object> = {
  externalDocs?: unknown
  discriminator?: unknown
  $schema?: string
  /** JSON Schema definitions that may be referenced from other schema locations. */
  $defs?: Record<string, SchemaObject<TKeywords>>
  /** Legacy draft-07 name for `$defs`. */
  definitions?: Record<string, SchemaObject<TKeywords>>
  deprecated?: boolean
  examples?: Array<unknown>
  readOnly?: boolean
  writeOnly?: boolean
  /**
   * Constrains the schema to a single fixed value (equivalent to a one-item `enum`).
   */
  const?: string | number | boolean | null
  /**
   * Media type of the schema content. Raw `'application/octet-stream'` content maps to `blob`.
   */
  contentMediaType?: string
  /**
   * Encoding applied to string content, such as `base64`.
   */
  contentEncoding?: string
  /**
   * Schema of the decoded value a string with `contentMediaType` holds.
   */
  contentSchema?: SchemaObject<TKeywords> | ReferenceObject
  $ref?: string
  /**
   * Positional tuple items.
   */
  prefixItems?: Array<SchemaObject<TKeywords> | ReferenceObject>
  /**
   * JSON Schema: maps regex patterns to sub-schemas for validating additional properties.
   */
  patternProperties?: Record<string, SchemaObject<TKeywords> | boolean>
  /**
   * Single-schema form of `items`. Narrowed from the base type to take precedence over the tuple overload.
   *
   * Alongside `prefixItems`, the JSON Schema boolean form applies: `items: false` closes the tuple
   * (no extra elements allowed), while `items: true` is equivalent to an unconstrained rest.
   */
  items?: SchemaObject<TKeywords> | ReferenceObject | boolean
  properties?: Record<string, SchemaObject<TKeywords> | ReferenceObject | boolean>
  additionalProperties?: SchemaObject<TKeywords> | ReferenceObject | boolean
  allOf?: Array<SchemaObject<TKeywords> | ReferenceObject | boolean>
  anyOf?: Array<SchemaObject<TKeywords> | ReferenceObject | boolean>
  oneOf?: Array<SchemaObject<TKeywords> | ReferenceObject | boolean>
  not?: SchemaObject<TKeywords> | ReferenceObject | boolean
  unevaluatedProperties?: SchemaObject<TKeywords> | ReferenceObject | boolean
  unevaluatedItems?: SchemaObject<TKeywords> | ReferenceObject | boolean
  contains?: SchemaObject<TKeywords> | ReferenceObject
  minContains?: number
  maxContains?: number
  if?: SchemaObject<TKeywords> | ReferenceObject
  then?: SchemaObject<TKeywords> | ReferenceObject
  else?: SchemaObject<TKeywords> | ReferenceObject
  dependentRequired?: Record<string, Array<string>>
  dependentSchemas?: Record<string, SchemaObject<TKeywords> | ReferenceObject>
  /**
   * Allowed values for this schema.
   */
  enum?: Array<string | number | boolean | null>
} & TKeywords &
  (JSONSchema4 | JSONSchema6 | JSONSchema7)

/**
 * A `$ref` that points to a schema.
 */
export type ReferenceObject = { $ref: string }

/**
 * The part of a spec the parser reads next to the schemas themselves.
 */
export type SchemaDocument = { components?: { schemas?: Record<string, unknown> } }
