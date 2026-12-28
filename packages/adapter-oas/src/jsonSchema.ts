import type { JSONSchema4, JSONSchema6, JSONSchema7 } from 'json-schema'

/**
 * A JSON Schema. `TKeywords` holds the keywords a spec adds to it, at every level.
 *
 * @example
 * ```ts
 * const schema: JsonSchema = {
 *   type: 'string',
 *   const: 'dog',
 *   contentMediaType: 'application/octet-stream',
 * }
 * ```
 */
export type JsonSchema<TKeywords extends object = object> = {
  $schema?: string
  /** JSON Schema definitions that may be referenced from other schema locations. */
  $defs?: Record<string, JsonSchema<TKeywords>>
  /** Legacy draft-07 name for `$defs`. */
  definitions?: Record<string, JsonSchema<TKeywords>>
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
  contentSchema?: JsonSchema<TKeywords> | ReferenceObject
  $ref?: string
  /**
   * Positional tuple items.
   */
  prefixItems?: Array<JsonSchema<TKeywords> | ReferenceObject>
  /**
   * JSON Schema: maps regex patterns to sub-schemas for validating additional properties.
   */
  patternProperties?: Record<string, JsonSchema<TKeywords> | boolean>
  /**
   * Single-schema form of `items`. Narrowed from the base type to take precedence over the tuple overload.
   *
   * Alongside `prefixItems`, the JSON Schema boolean form applies: `items: false` closes the tuple
   * (no extra elements allowed), while `items: true` is equivalent to an unconstrained rest.
   */
  items?: JsonSchema<TKeywords> | ReferenceObject | boolean
  properties?: Record<string, JsonSchema<TKeywords> | ReferenceObject | boolean>
  additionalProperties?: JsonSchema<TKeywords> | ReferenceObject | boolean
  allOf?: Array<JsonSchema<TKeywords> | ReferenceObject | boolean>
  anyOf?: Array<JsonSchema<TKeywords> | ReferenceObject | boolean>
  oneOf?: Array<JsonSchema<TKeywords> | ReferenceObject | boolean>
  not?: JsonSchema<TKeywords> | ReferenceObject | boolean
  unevaluatedProperties?: JsonSchema<TKeywords> | ReferenceObject | boolean
  unevaluatedItems?: JsonSchema<TKeywords> | ReferenceObject | boolean
  contains?: JsonSchema<TKeywords> | ReferenceObject
  minContains?: number
  maxContains?: number
  if?: JsonSchema<TKeywords> | ReferenceObject
  then?: JsonSchema<TKeywords> | ReferenceObject
  else?: JsonSchema<TKeywords> | ReferenceObject
  dependentRequired?: Record<string, Array<string>>
  dependentSchemas?: Record<string, JsonSchema<TKeywords> | ReferenceObject>
  /**
   * Allowed values for this schema.
   */
  enum?: Array<string | number | boolean | null>
} & TKeywords &
  (JSONSchema4 | JSONSchema6 | JSONSchema7)

/**
 * A `$ref` that points to a schema.
 */
type ReferenceObject = { $ref: string }
