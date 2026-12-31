import { defined } from '@internals/utils'
import type { ast } from '@kubb/kit'
import { metaDataKeys } from '../schema/keywords.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { createNode } from '../context/create-node.ts'
import type { ConvertContext } from '../context/convert-context.ts'

type NamedEnumValue = NonNullable<ast.EnumSchemaNode['namedEnumValues']>[number]

const ANNOTATIONS = new Set([...metaDataKeys, 'xml', 'externalDocs'])
const UNION_KEYS = new Set([...ANNOTATIONS, 'type', 'nullable', 'oneOf', 'anyOf'])
const MEMBER_KEYS = new Set([...ANNOTATIONS, 'type', 'const'])

function hasOnlyKeys(schema: unknown, keys: ReadonlySet<string>): schema is SchemaObject {
  return typeof schema === 'object' && schema !== null && !Array.isArray(schema) && Object.keys(schema).every((key) => keys.has(key) || key.startsWith('x-'))
}

function isEnumValue(value: unknown): value is string | number {
  return typeof value === 'string' || Number.isFinite(value)
}

function matchesType(type: SchemaObject['type'], value: string | number): boolean {
  return type === undefined || type === typeof value || (type === 'integer' && typeof value === 'number' && Number.isInteger(value))
}

/** Reads a union member as a named enum value, or `undefined` when the enum would lose a part of the member. */
function toNamedValue(member: unknown, unionType: SchemaObject['type']): NamedEnumValue | undefined {
  if (!hasOnlyKeys(member, MEMBER_KEYS)) return undefined
  const { const: value, title, description } = member
  if (!isEnumValue(value) || typeof title !== 'string' || !title.trim()) return undefined
  if (!matchesType(unionType, value) || !matchesType(member.type, value)) return undefined

  return { name: title, value, primitive: typeof value === 'number' ? 'number' : 'string', description }
}

function hasDuplicates(values: Array<unknown>): boolean {
  return new Set(values).size !== values.length
}

/** Recognizes annotated const unions only when replacing them cannot discard validation constraints. */
export function convertAnnotatedEnum(context: ConvertContext): ast.SchemaNode | undefined {
  const { schema } = context
  if (!hasOnlyKeys(schema, UNION_KEYS) || (schema.oneOf !== undefined && schema.anyOf !== undefined)) return undefined
  const members = schema.oneOf ?? schema.anyOf
  if (!members?.length) return undefined

  const namedEnumValues = members.map((member) => toNamedValue(member, schema.type)).filter((value) => value !== undefined)
  if (namedEnumValues.length !== members.length) return undefined
  if (hasDuplicates(namedEnumValues.map(({ name }) => name)) || hasDuplicates(namedEnumValues.map(({ value }) => value))) return undefined

  const { primitive } = defined(namedEnumValues[0])
  if (namedEnumValues.some((value) => value.primitive !== primitive)) return undefined

  return createNode(context, { type: 'enum', primitive, namedEnumValues })
}
