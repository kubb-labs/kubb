import { nodeKinds } from '../constants.ts'
import type { ObjectSchemaNode, PrimitiveSchemaType, PropertyNode, SchemaNode, SchemaNodeByType } from '../generated/nodes.ts'
import type { DistributiveOmit } from './base.ts'

export type {
  ArraySchemaNode,
  BlobSchemaNode,
  CompositeSchemaNodeBase,
  DateSchemaNode,
  DatetimeSchemaNode,
  EnumSchemaNode,
  EnumValueNode,
  FormatStringSchemaNode,
  IntersectionSchemaNode,
  NotSchemaNode,
  NumberSchemaNode,
  ObjectSchemaNode,
  PrimitiveSchemaType,
  RefSchemaNode,
  ScalarSchemaNode,
  ScalarSchemaType,
  SchemaNode,
  SchemaNodeBase,
  SchemaNodeByType,
  SchemaType,
  StringSchemaNode,
  TemporalSchemaNodeBase,
  TimeSchemaNode,
  UnionSchemaNode,
  UrlSchemaNode,
} from '../generated/nodes.ts'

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
