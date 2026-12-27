import type { JSONSchema4, JSONSchema6, JSONSchema7 } from 'json-schema'

/**
 * A JSON Schema, with the keywords that API specs add to it, such as `discriminator` and `nullable`.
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
   * Vendor extension that marks a schema as nullable without `type: ['null', ...]`.
   */
  'x-nullable'?: boolean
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
  contentSchema?: SchemaObject | ReferenceObject
  $ref?: string
  /**
   * Positional tuple items.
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
  properties?: Record<string, SchemaObject | ReferenceObject | boolean>
  additionalProperties?: SchemaObject | ReferenceObject | boolean
  allOf?: Array<SchemaObject | ReferenceObject | boolean>
  anyOf?: Array<SchemaObject | ReferenceObject | boolean>
  oneOf?: Array<SchemaObject | ReferenceObject | boolean>
  not?: SchemaObject | ReferenceObject | boolean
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
} & (JSONSchema4 | JSONSchema6 | JSONSchema7)

/**
 * Tells which member of a `oneOf` or `anyOf` a value is, by the value of one property.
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
 * A `$ref` that points to a schema.
 */
export type ReferenceObject = { $ref: string }

/**
 * The part of a spec the parser reads next to the schemas themselves.
 */
export type SchemaDocument = { components?: { schemas?: Record<string, unknown> } }
