import { kinds, refTarget } from './node-kinds.ts'
import type { BaseNode, DistributiveOmit } from './base.ts'
import type { ExternalDocs } from './input.ts'
import type { PropertyNode } from './property.ts'

/**
 * Subset of {@link SchemaType} covering the primitives plus `object`, `array`, and `date`; `types` documents each.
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
 * Scalar schema types without extra object/array/ref structure or constraints.
 */
export type ScalarSchemaType = 'boolean' | 'null' | 'any' | 'unknown' | 'void' | 'never' | 'ipv4' | 'ipv6'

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
   */
  name?: string | undefined
  /**
   * Short schema title.
   */
  title?: string | undefined
  /**
   * Schema description text.
   */
  description?: string | undefined
  /**
   * Whether `null` is allowed.
   */
  nullable?: boolean | undefined
  /**
   * Whether the field is optional.
   */
  optional?: boolean | undefined
  /**
   * Both optional and nullable (`optional` + `nullable`).
   */
  nullish?: boolean | undefined
  /**
   * Whether the schema is deprecated.
   */
  deprecated?: boolean | undefined
  /**
   * Whether the schema is read-only.
   */
  readOnly?: boolean | undefined
  /**
   * Whether the schema is write-only.
   */
  writeOnly?: boolean | undefined
  /**
   * Default value.
   */
  default?: unknown
  /**
   * Example values from an `examples` array.
   */
  examples?: Array<unknown> | undefined
  /**
   * Base primitive type.
   * For example, this is `'string'` for a `uuid` schema.
   */
  primitive?: PrimitiveSchemaType | undefined
  /**
   * Schema `format` value.
   */
  format?: string | undefined
  externalDocs?: ExternalDocs | undefined
  /** Vendor extensions (`x-*` keys) from the source schema, copied as-is. */
  extensions?: Record<string, unknown> | undefined
  /**
   * `if`/`then`/`else`, `dependentRequired` and `dependentSchemas`. A required `unknown` property in `if` means "key is present".
   * Visitors do not walk it.
   */
  conditionals?: Array<{ if: SchemaNode; then?: SchemaNode | undefined; else?: SchemaNode | undefined }> | undefined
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
  additionalProperties?: SchemaNode | boolean | undefined
  /**
   * Pattern-based property schemas.
   */
  patternProperties?: Record<string, SchemaNode> | undefined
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
  propertyNames?: SchemaNode | undefined
  /**
   * Minimum number of properties allowed.
   */
  min?: number | undefined
  /**
   * Maximum number of properties allowed.
   */
  max?: number | undefined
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
  items?: Array<SchemaNode> | undefined
  /**
   * Tuple rest-item schema for elements beyond positional `items`.
   */
  rest?: SchemaNode | undefined
  /**
   * Minimum item count (or tuple length).
   */
  min?: number | undefined
  /**
   * Maximum item count (or tuple length).
   */
  max?: number | undefined
  /**
   * Whether all items must be unique.
   */
  unique?: boolean | undefined
  /**
   * At least `min` (default 1) and at most `max` items match `schema`. Visitors do not walk `schema`.
   */
  contains?: { schema: SchemaNode; min?: number | undefined; max?: number | undefined } | undefined
}

/**
 * Shared shape for union and intersection schemas.
 */
export type CompositeSchemaNodeBase = SchemaNodeBase & {
  /**
   * Member schemas.
   */
  members?: Array<SchemaNode> | undefined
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
  discriminatorPropertyName?: string | undefined
  /**
   * How many union members must be valid.
   * - `'one'`: exactly one member, from `oneOf`
   * - `'any'`: any number of members, from `anyOf`
   */
  strategy?: 'one' | 'any' | undefined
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
  description?: string | undefined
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
   * Enum values in simple form. The parser sets `nullable: true` for an enum that allows `null`, and never emits a `null` member.
   */
  enumValues?: Array<string | number | boolean | null> | undefined
  /**
   * Enum values in named form.
   * If present, this is used instead of `enumValues`.
   */
  namedEnumValues?: Array<EnumValueNode> | undefined
  /**
   * The referenced enum these values narrow, such as `PetType` for a discriminant `'cat'`. Not walked, so it adds no import.
   */
  memberOf?: RefSchemaNode | undefined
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
   */
  name?: string | undefined
  /**
   * Original `$ref` path, for example, `#/components/schemas/Order`.
   * Used to resolve names later.
   */
  ref?: string | undefined
  /**
   * Emitted name of the referenced schema when it differs from the pointer's last segment,
   * for example after a collision rename (`Order` becomes `OrderSchema`) or a macro rename.
   * Resolve display and import names through `ast.ref.getName`, which prefers this field and
   * falls back to the pointer segment, then `name`.
   */
  targetName?: string | undefined
  /**
   * Pattern copied from a sibling `pattern` field.
   */
  pattern?: string | undefined
  /**
   * The schema this ref points at. {@link createSchema} sets it, and `ast.ref.getTarget` reads it.
   *
   * A symbol key, so it is copied by a spread and left out of JSON.
   */
  [refTarget]?: SchemaNode | undefined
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
  offset?: boolean | undefined
  /**
   * Whether the datetime is local (no timezone, `dateType: 'stringLocal'`).
   */
  local?: boolean | undefined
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
  min?: number | undefined
  /**
   * Maximum string length.
   */
  max?: number | undefined
  /**
   * Regex pattern.
   */
  pattern?: string | undefined
  /**
   * The value the string encodes, such as a JSON document or `base64` bytes. Visitors do not walk `schema`.
   */
  content?:
    | {
        mediaType?: string | undefined
        encoding?: string | undefined
        schema?: SchemaNode | undefined
      }
    | undefined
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
  min?: number | undefined
  /**
   * Maximum value.
   */
  max?: number | undefined
  /**
   * Bounds the value may not equal: it must be greater than `min` and less than `max`.
   */
  exclusive?: { min?: number | undefined; max?: number | undefined } | undefined
  /**
   * The value must be a multiple of this number.
   */
  multipleOf?: number | undefined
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
  type: ScalarSchemaType
}

/** Binary data schema node, such as a `format: binary` string. */
export type BlobSchemaNode = SchemaNodeBase & {
  type: 'blob'
  /** The media type and encoding of the bytes, from `contentMediaType` and `contentEncoding`. */
  content?: StringSchemaNode['content'] | undefined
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
  path?: string | undefined
  /**
   * Minimum string length.
   */
  min?: number | undefined
  /**
   * Maximum string length.
   */
  max?: number | undefined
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
  min?: number | undefined
  /**
   * Maximum string length.
   */
  max?: number | undefined
}

/**
 * Mapping from schema type literals to concrete schema node types.
 * Used by `narrow`.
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

export type CreateSchemaObjectInput = Omit<ObjectSchemaNode, 'kind' | 'properties' | 'primitive'> & {
  properties?: Array<PropertyNode> | undefined
  primitive?: 'object' | undefined
}
export type CreateSchemaRefInput = Omit<RefSchemaNode, 'kind'> & {
  /**
   * The parsed schema the ref points at, for `ast.ref.getTarget`. Leave it out when the ref does not resolve or is circular.
   */
  schema?: SchemaNode | undefined
}
export type CreateSchemaInput = CreateSchemaObjectInput | CreateSchemaRefInput | DistributiveOmit<Exclude<SchemaNode, ObjectSchemaNode | RefSchemaNode>, 'kind'>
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
 * The `schema` of a ref becomes the target that `ast.ref.getTarget` returns.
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
  // Spreads the props whole, since this runs for every schema and taking `...rest` out of an object is about 6 times slower.
  if (props.type === 'object') {
    // The first two keys only hold their place in the key order.
    const node = { properties: undefined, primitive: undefined, ...props, kind: kinds.schema }
    return Object.assign(node, { properties: props.properties ?? [], primitive: props.primitive ?? 'object' })
  }

  if (props.type === 'ref') {
    if (!('schema' in props)) return { ...props, kind: kinds.schema }
    const { schema, ...rest } = props
    return { ...rest, ...(schema ? { [refTarget]: schema } : {}), kind: kinds.schema }
  }

  const node: SchemaNode = { primitive: undefined, ...props, kind: kinds.schema }
  node.primitive ??= TYPE_TO_PRIMITIVE[props.type]
  return node
}

/**
 * Narrows a `SchemaNode` to the variant that matches `type`.
 *
 * @example
 * ```ts
 * const schema = createSchema({ type: 'string' })
 * const stringNode = narrow(schema, 'string') // StringSchemaNode | undefined
 * ```
 */
export function narrow<T extends SchemaNode['type']>(node: SchemaNode | undefined, type: T): SchemaNodeByType[T] | undefined {
  return node?.type === type ? (node as SchemaNodeByType[T]) : undefined
}

/**
 * Generic JSON Schema optionality: a non-required field is optional, and a
 * non-required nullable field is nullish.
 */
export function applyOptionality(schema: SchemaNode, required: boolean): SchemaNode {
  const nullable = schema.nullable ?? false

  return {
    ...schema,
    optional: !required && !nullable ? true : undefined,
    nullish: !required && nullable ? true : undefined,
  }
}
