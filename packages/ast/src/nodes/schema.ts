import { nodeKinds } from '../constants.ts'
import type { BaseNode, DistributiveOmit } from './base.ts'
import type { ExternalDocs } from './input.ts'
import type { PropertyNode } from './property.ts'

/**
 * Subset of {@link SchemaType} covering the primitives plus `object`, `array`, and `date`; `schemaTypes` documents each.
 */
export type PrimitiveSchemaType =
  | 'string'
  | 'number'
  | 'integer'
  | 'bigint'
  | 'boolean'
  | 'null'
  | 'any'
  | 'unknown'
  | 'void'
  | 'never'
  | 'object'
  | 'array'
  | 'date'

/**
 * All schema type strings, one per key of {@link SchemaNodeByType}.
 */
export type SchemaType = keyof SchemaNodeByType

/**
 * Scalar schema types without extra object/array/ref structure or constraints. `blob` stays for compatibility, but a blob node is a `BlobSchemaNode`.
 */
export type ScalarSchemaType = 'boolean' | 'null' | 'any' | 'unknown' | 'void' | 'never' | 'blob' | 'ipv4' | 'ipv6'

/**
 * Fields shared by all schema nodes.
 */
export type SchemaNodeBase = BaseNode & {
  /**
   * Node kind.
   */
  kind: 'Schema'
  /**
   * Schema name for named definitions (for example, `"Pet"`).
   * Inline schemas omit this field.
   * `null` means Kubb has processed this and determined there is no applicable name.
   * `undefined` means the name has not been set yet.
   */
  name?: string | null
  /**
   * Short schema title.
   */
  title?: string
  /**
   * Schema description text.
   */
  description?: string
  /**
   * Whether `null` is allowed.
   */
  nullable?: boolean
  /**
   * Whether the field is optional.
   */
  optional?: boolean
  /**
   * Both optional and nullable (`optional` + `nullable`).
   */
  nullish?: boolean
  /**
   * Whether the schema is deprecated.
   */
  deprecated?: boolean
  /**
   * Whether the schema is read-only.
   */
  readOnly?: boolean
  /**
   * Whether the schema is write-only.
   */
  writeOnly?: boolean
  /**
   * Default value.
   */
  default?: unknown
  /**
   * Example values from an `examples` array.
   */
  examples?: Array<unknown>
  /**
   * Base primitive type.
   * For example, this is `'string'` for a `uuid` schema.
   */
  primitive?: PrimitiveSchemaType
  /**
   * Schema `format` value.
   */
  format?: string
  externalDocs?: ExternalDocs
  /** Vendor extensions (`x-*` keys) from the source schema, copied as-is. */
  extensions?: Record<string, unknown>
  /**
   * `if`/`then`/`else`, `dependentRequired` and `dependentSchemas`. A required `unknown` property in `if` means "key is present".
   * Visitors do not walk it.
   */
  conditionals?: Array<{ if: SchemaNode; then?: SchemaNode; else?: SchemaNode }>
}

/**
 * A key of an object schema from a database source.
 */
export type SchemaKey = {
  /**
   * `'primary'` identifies a record, `'unique'` forbids two records with the same values, and `'index'` only speeds up lookups.
   */
  kind: 'primary' | 'unique' | 'index'
  /**
   * Names of the properties the key covers, in key order.
   */
  properties: Array<string>
  /**
   * Name of the key in the source, such as a constraint name.
   */
  name?: string
}

/**
 * Object schema with ordered properties.
 *
 * @example
 * ```ts
 * const objectSchema: ObjectSchemaNode = {
 *   kind: 'Schema',
 *   type: 'object',
 *   properties: [],
 * }
 * ```
 */
export type ObjectSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'object'
  /**
   * Primitive type, always `'object'` for object schemas.
   */
  primitive: 'object'
  /**
   * Ordered object properties.
   */
  properties: Array<PropertyNode>
  /**
   * Additional object properties behavior:
   * - `true`: allow any value
   * - `false`: reject unknown properties
   * - `SchemaNode`: allow values that match that schema
   * - `undefined`: no additional properties constraint (open object)
   */
  additionalProperties?: SchemaNode | boolean
  /**
   * Pattern-based property schemas.
   */
  patternProperties?: Record<string, SchemaNode>
  /**
   * Schema that each property name must match.
   *
   * @example
   * ```ts
   * const objectSchema: ObjectSchemaNode = {
   *   kind: 'Schema',
   *   type: 'object',
   *   primitive: 'object',
   *   properties: [],
   *   propertyNames: { kind: 'Schema', type: 'string', primitive: 'string', pattern: '^[a-z]+$' },
   * }
   * ```
   */
  propertyNames?: SchemaNode
  /**
   * Minimum number of properties allowed.
   */
  min?: number
  /**
   * Maximum number of properties allowed.
   */
  max?: number
  /**
   * Keys of a record from a database source, such as a SQL table: its primary key, unique constraints, and indexes.
   * Each names one or more entries of `properties`. Absent for a source without keys, such as OpenAPI.
   *
   * @example
   * ```ts
   * keys: [
   *   { kind: 'primary', properties: ['id'] },
   *   { kind: 'unique', properties: ['tenantId', 'email'] },
   * ]
   * ```
   */
  keys?: Array<SchemaKey>
  /**
   * @deprecated Use `min`. Removed in Kubb v6.
   */
  minProperties?: number
  /**
   * @deprecated Use `max`. Removed in Kubb v6.
   */
  maxProperties?: number
}

/**
 * Array-like schema (`array` or `tuple`).
 *
 * @example
 * ```ts
 * const arraySchema: ArraySchemaNode = {
 *   kind: 'Schema',
 *   type: 'array',
 *   items: [],
 * }
 * ```
 */
export type ArraySchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator (`array` or `tuple`).
   */
  type: 'array' | 'tuple'
  /**
   * Item schemas.
   */
  items?: Array<SchemaNode>
  /**
   * Tuple rest-item schema for elements beyond positional `items`.
   */
  rest?: SchemaNode
  /**
   * Minimum item count (or tuple length).
   */
  min?: number
  /**
   * Maximum item count (or tuple length).
   */
  max?: number
  /**
   * Whether all items must be unique.
   */
  unique?: boolean
  /**
   * At least `min` (default 1) and at most `max` items match `schema`. Visitors do not walk `schema`.
   */
  contains?: { schema: SchemaNode; min?: number; max?: number }
}

/**
 * Shared shape for union and intersection schemas.
 */
export type CompositeSchemaNodeBase = SchemaNodeBase & {
  /**
   * Member schemas.
   */
  members?: Array<SchemaNode>
}

/**
 * Union schema, often from `oneOf` or `anyOf`.
 *
 * @example
 * ```ts
 * const unionSchema: UnionSchemaNode = {
 *   kind: 'Schema',
 *   type: 'union',
 *   members: [],
 * }
 * ```
 */
export type UnionSchemaNode = CompositeSchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'union'
  /**
   * Discriminator property name for a polymorphic union.
   */
  discriminatorPropertyName?: string
  /**
   * How many union members must be valid.
   * - `'one'`: exactly one member, from `oneOf`
   * - `'any'`: any number of members, from `anyOf`
   */
  strategy?: 'one' | 'any'
}

/**
 * Intersection schema, often from `allOf`.
 *
 * @example
 * ```ts
 * const intersectionSchema: IntersectionSchemaNode = {
 *   kind: 'Schema',
 *   type: 'intersection',
 *   members: [],
 * }
 * ```
 */
export type IntersectionSchemaNode = CompositeSchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'intersection'
}

/** Negation from `not`: the value must not match its single member. Printers that cannot express it return `null`. */
export type NotSchemaNode = CompositeSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'not'
}

/**
 * One named enum item.
 */
export type EnumValueNode = {
  /**
   * Enum item name.
   */
  name: string
  /**
   * Enum item value.
   */
  value: string | number | boolean
  /**
   * Primitive type of the enum value.
   */
  primitive: Extract<PrimitiveSchemaType, 'string' | 'number' | 'boolean'>
  /**
   * Label for the enum item, taken from the `x-enumDescriptions` or
   * `x-enum-descriptions` vendor extension. A printer can render it as
   * a comment on the matching enum member.
   */
  description?: string
}

/**
 * Enum schema node.
 *
 * @example
 * ```ts
 * const enumSchema: EnumSchemaNode = {
 *   kind: 'Schema',
 *   type: 'enum',
 *   enumValues: ['a', 'b'],
 * }
 * ```
 */
export type EnumSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'enum'
  /**
   * Enum values in simple form.
   */
  enumValues?: Array<string | number | boolean | null>
  /**
   * Enum values in named form.
   * If present, this is used instead of `enumValues`.
   */
  namedEnumValues?: Array<EnumValueNode>
  /**
   * The referenced enum these values narrow, such as `PetType` for a discriminant `'cat'`. Not walked, so it adds no import.
   */
  memberOf?: RefSchemaNode
}

/**
 * Reference schema that points to another schema definition.
 *
 * @example
 * ```ts
 * const refSchema: RefSchemaNode = {
 *   kind: 'Schema',
 *   type: 'ref',
 *   ref: '#/components/schemas/Pet',
 * }
 * ```
 */
export type RefSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'ref'
  /**
   * Referenced schema name.
   * `null` means Kubb has processed this and determined there is no applicable name.
   */
  name?: string | null
  /**
   * Original `$ref` path, for example, `#/components/schemas/Order`.
   * Used to resolve names later.
   */
  ref?: string
  /**
   * Emitted name of the referenced schema when it differs from the pointer's last segment,
   * for example after a collision rename (`Order` becomes `OrderSchema`) or a macro rename.
   * Resolve display and import names through `ast.ref.getName`, which prefers this field and
   * falls back to the pointer segment, then `name`.
   */
  targetName?: string
  /**
   * Pattern copied from a sibling `pattern` field.
   */
  pattern?: string
  /**
   * The fully-parsed schema this ref resolves to, so its structure (`primitive`, `properties`)
   * can be read without following the reference. Populated during parsing when the
   * definition resolves, `null` when it can't or the ref is circular, and `undefined` when
   * resolution has not been attempted.
   */
  schema?: SchemaNode | null
}

/**
 * Datetime schema.
 *
 * @example
 * ```ts
 * const datetimeSchema: DatetimeSchemaNode = { kind: 'Schema', type: 'datetime' }
 * ```
 */
export type DatetimeSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'datetime'
  /**
   * Whether the datetime includes a timezone offset (`dateType: 'stringOffset'`).
   */
  offset?: boolean
  /**
   * Whether the datetime is local (no timezone, `dateType: 'stringLocal'`).
   */
  local?: boolean
}

/**
 * Shared base for `date` and `time` schemas.
 */
export type TemporalSchemaNodeBase<T extends 'date' | 'time'> = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: T
  /**
   * Output representation in generated code.
   */
  representation: 'date' | 'string'
}

/**
 * Date schema node.
 *
 * @example
 * ```ts
 * const dateSchema: DateSchemaNode = { kind: 'Schema', type: 'date', representation: 'string' }
 * ```
 */
export type DateSchemaNode = TemporalSchemaNodeBase<'date'>

/**
 * Time schema node.
 *
 * @example
 * ```ts
 * const timeSchema: TimeSchemaNode = { kind: 'Schema', type: 'time', representation: 'string' }
 * ```
 */
export type TimeSchemaNode = TemporalSchemaNodeBase<'time'>

/**
 * String schema node.
 *
 * @example
 * ```ts
 * const stringSchema: StringSchemaNode = { kind: 'Schema', type: 'string' }
 * ```
 */
export type StringSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'string'
  /**
   * Minimum string length.
   */
  min?: number
  /**
   * Maximum string length.
   */
  max?: number
  /**
   * Regex pattern.
   */
  pattern?: string
  /**
   * The value the string encodes, such as a JSON document or `base64` bytes. Visitors do not walk `schema`.
   */
  content?: {
    mediaType?: string
    encoding?: string
    schema?: SchemaNode
  }
}

/**
 * Numeric schema (`number`, `integer`, or `bigint`).
 *
 * @example
 * ```ts
 * const numberSchema: NumberSchemaNode = { kind: 'Schema', type: 'number' }
 * ```
 */
export type NumberSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'number' | 'integer' | 'bigint'
  /**
   * Minimum value.
   */
  min?: number
  /**
   * Maximum value.
   */
  max?: number
  /**
   * Bounds the value may not equal: it must be greater than `min` and less than `max`.
   */
  exclusive?: { min?: number; max?: number }
  /**
   * @deprecated Use `exclusive.min`. Removed in Kubb v6.
   */
  exclusiveMinimum?: number
  /**
   * @deprecated Use `exclusive.max`. Removed in Kubb v6.
   */
  exclusiveMaximum?: number
  /**
   * The value must be a multiple of this number.
   */
  multipleOf?: number
}

/**
 * Scalar schema with no extra constraints.
 *
 * @example
 * ```ts
 * const anySchema: ScalarSchemaNode = { kind: 'Schema', type: 'any' }
 * ```
 */
export type ScalarSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: Exclude<ScalarSchemaType, 'blob'>
}

/** Binary data schema node, such as a `format: binary` string. */
export type BlobSchemaNode = SchemaNodeBase & {
  type: 'blob'
  /** The media type and encoding of the bytes, from `contentMediaType` and `contentEncoding`. */
  content?: StringSchemaNode['content']
}

/**
 * URL schema node.
 * Can include a path template for template literal types.
 *
 * @example
 * ```ts
 * const urlSchema: UrlSchemaNode = { kind: 'Schema', type: 'url', path: '/pets/{petId}' }
 * ```
 */
export type UrlSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'url'
  /**
   * Path template, for example, `'/pets/{petId}'`.
   */
  path?: string
  /**
   * Minimum string length.
   */
  min?: number
  /**
   * Maximum string length.
   */
  max?: number
}

/**
 * Format-string schema for string-based formats that support length constraints.
 *
 * @example
 * ```ts
 * const uuidSchema: FormatStringSchemaNode = { kind: 'Schema', type: 'uuid', min: 36, max: 36 }
 * ```
 */
export type FormatStringSchemaNode = SchemaNodeBase & {
  /**
   * Schema type discriminator.
   */
  type: 'uuid' | 'email'
  /**
   * Minimum string length.
   */
  min?: number
  /**
   * Maximum string length.
   */
  max?: number
}

/**
 * Mapping from schema type literals to concrete schema node types.
 * Used by `narrowSchema`.
 */
export type SchemaNodeByType = {
  object: ObjectSchemaNode
  array: ArraySchemaNode
  tuple: ArraySchemaNode
  union: UnionSchemaNode
  intersection: IntersectionSchemaNode
  not: NotSchemaNode
  enum: EnumSchemaNode
  ref: RefSchemaNode
  datetime: DatetimeSchemaNode
  date: DateSchemaNode
  time: TimeSchemaNode
  string: StringSchemaNode
  number: NumberSchemaNode
  integer: NumberSchemaNode
  bigint: NumberSchemaNode
  boolean: ScalarSchemaNode
  null: ScalarSchemaNode
  any: ScalarSchemaNode
  unknown: ScalarSchemaNode
  void: ScalarSchemaNode
  never: ScalarSchemaNode
  uuid: FormatStringSchemaNode
  email: FormatStringSchemaNode
  url: UrlSchemaNode
  ipv4: ScalarSchemaNode
  ipv6: ScalarSchemaNode
  blob: BlobSchemaNode
}

/**
 * Union of all schema node types.
 */
export type SchemaNode =
  | ObjectSchemaNode
  | ArraySchemaNode
  | UnionSchemaNode
  | IntersectionSchemaNode
  | NotSchemaNode
  | EnumSchemaNode
  | RefSchemaNode
  | DatetimeSchemaNode
  | DateSchemaNode
  | TimeSchemaNode
  | StringSchemaNode
  | NumberSchemaNode
  | UrlSchemaNode
  | FormatStringSchemaNode
  | ScalarSchemaNode
  | BlobSchemaNode

export type CreateSchemaObjectInput = Omit<ObjectSchemaNode, 'kind' | 'properties' | 'primitive'> & { properties?: Array<PropertyNode>; primitive?: 'object' }
export type CreateSchemaInput = CreateSchemaObjectInput | DistributiveOmit<Exclude<SchemaNode, ObjectSchemaNode>, 'kind'>
export type CreateSchemaOutput<T extends CreateSchemaInput> = SchemaNodeByType[T['type']] & { kind: 'Schema' }

/**
 * Maps schema `type` to its underlying `primitive`.
 * Primitive types map to themselves and special string formats map to `'string'`.
 * Any type not listed here (such as `ref`, `enum`, `union`, `intersection`, `not`, `tuple`, `ipv4`, `ipv6`, `blob`) has no `primitive`.
 */
const TYPE_TO_PRIMITIVE: Partial<Record<SchemaNode['type'], PrimitiveSchemaType>> = {
  string: 'string',
  number: 'number',
  integer: 'integer',
  bigint: 'bigint',
  boolean: 'boolean',
  null: 'null',
  any: 'any',
  unknown: 'unknown',
  void: 'void',
  never: 'never',
  object: 'object',
  array: 'array',
  date: 'date',
  uuid: 'string',
  email: 'string',
  url: 'string',
  datetime: 'string',
  time: 'string',
}

/**
 * Creates a `SchemaNode`, narrowed to the variant of `props.type`. Object schemas default
 * `properties` to an empty array, and `primitive` is inferred from `type` when not explicitly provided.
 *
 * @example
 * ```ts
 * const scalar = createSchema({ type: 'string' })
 * // { kind: 'Schema', type: 'string', primitive: 'string' }
 * ```
 *
 * @example
 * ```ts
 * const object = createSchema({ type: 'object' })
 * // { kind: 'Schema', type: 'object', primitive: 'object', properties: [] }
 * ```
 */
export function createSchema<T extends CreateSchemaInput>(props: T): CreateSchemaOutput<T>
export function createSchema(props: CreateSchemaInput): SchemaNode
export function createSchema(props: CreateSchemaInput): SchemaNode {
  if (props.type === 'object') {
    return { properties: [], primitive: 'object', ...props, kind: nodeKinds.schema }
  }

  return { primitive: TYPE_TO_PRIMITIVE[props.type], ...props, kind: nodeKinds.schema }
}
