import { defined, isObject } from '@internals/utils'
import { ast } from '@kubb/kit'
import { enumDescriptionKeys, enumExtensionKeys } from '../schema/keywords.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { getDefault } from '../schema/schema-checks.ts'
import { createNode } from '../context/create-node.ts'
import type { ConvertContext } from '../context/convert-context.ts'
import { createNullNode, getNumericConstraints } from './scalar.ts'
import { isSchema } from '../schema/subschemas.ts'

type EnumValue = string | number | boolean
type NamedEnumValue = NonNullable<ast.EnumSchemaNode['namedEnumValues']>[number]

/**
 * Normalizes malformed `{ type: 'array', enum: [...] }` schemas by moving enum values into items.
 *
 * This pattern violates the OpenAPI spec but appears in real specs. The fix moves enum values
 * from the array to its items sub-schema, so they are valid for downstream processing.
 *
 * @note A defensive measure for non-compliant specs.
 */
function normalizeArrayEnum(schema: SchemaObject): SchemaObject {
  const { enum: values = [], ...schemaWithoutEnum } = schema
  const normalizedItems: SchemaObject = {
    ...(isSchema(schema.items) ? schema.items : {}),
    enum: values,
  }
  // `SchemaObject` is a discriminated union; the spread can't be verified against every member
  // structurally, so the merge result is asserted rather than annotated.
  const merged = { ...schemaWithoutEnum, items: normalizedItems }

  return merged as SchemaObject
}

function getPrimitiveType(type: string | undefined): ast.PrimitiveSchemaType {
  if (type === 'number' || type === 'integer' || type === 'bigint') return type
  if (type === 'boolean') return 'boolean'

  return 'string'
}

/**
 * Whether an enum value fits the schema's numeric bounds.
 */
function isWithinBounds({ value, schema }: { value: unknown; schema: SchemaObject }): boolean {
  if (typeof value !== 'number') return true
  const { min, max, exclusive, multipleOf } = getNumericConstraints(schema)
  if (min !== undefined && value < min) return false
  if (max !== undefined && value > max) return false
  if (exclusive?.min !== undefined && value <= exclusive.min) return false
  if (exclusive?.max !== undefined && value >= exclusive.max) return false
  // The tolerance keeps float quotients such as `0.3 / 0.1` from failing.
  if (multipleOf !== undefined && Math.abs(value / multipleOf - Math.round(value / multipleOf)) > 1e-9) return false
  return true
}

/**
 * Builds the test for which `enum` entries stay: not `null`, and within the numeric bounds. `enum` and the bounds
 * apply together, so a value outside them is never valid. Bounds that exclude every value are a spec error, so
 * they are ignored rather than leaving an empty enum.
 */
function createEnumMemberFilter(schema: SchemaObject): (value: EnumValue | null | undefined) => value is EnumValue {
  const boundsApply = defined(schema.enum).some((value) => value !== null && isWithinBounds({ value, schema }))
  return (value): value is EnumValue => value !== null && value !== undefined && (!boundsApply || isWithinBounds({ value, schema }))
}

/**
 * Converts an OAS 3.1 `const` schema into a null scalar or a single-value `EnumSchemaNode`.
 */
export function convertConst(context: ConvertContext): ast.SchemaNode {
  const { schema, name } = context
  const constValue: EnumValue | null | undefined = schema.const

  if (constValue === null) {
    return createNullNode(schema, name)
  }

  return createNode(context, {
    type: 'enum',
    primitive: getPrimitiveType(typeof constValue),
    enumValues: [defined(constValue)],
  })
}

/**
 * Primitive of an enum's members. Without a `type`, the values decide: `{ enum: [0, 1] }` is a number enum.
 */
function getEnumPrimitive(type: string | undefined, values: Array<EnumValue>): 'number' | 'boolean' | 'string' {
  if (type === 'boolean') return 'boolean'
  if (type === 'number' || type === 'integer') return 'number'
  if (type !== undefined || values.length === 0) return 'string'
  if (values.every((value) => typeof value === 'boolean')) return 'boolean'
  if (values.every((value) => typeof value === 'number')) return 'number'

  return 'string'
}

/**
 * Reads the first of `keys` as a list that runs parallel to `enum`. The slots of removed values go too, so each entry stays with its value.
 */
function readMemberList<T>({
  schema,
  keys,
  isMember,
}: {
  schema: SchemaObject
  keys: ReadonlyArray<string>
  isMember: (value: EnumValue | null | undefined) => boolean
}): Array<T> {
  const key = keys.find((name) => name in schema)
  const list = key && isObject(schema) ? schema[key] : undefined

  return Array.isArray(list) ? list.filter((_, index) => isMember(defined(schema.enum)[index])) : []
}

/**
 * Drops each entry whose name or value an earlier entry already has.
 */
function removeDuplicates(entries: Array<NamedEnumValue>): Array<NamedEnumValue> {
  const names = new Set<string>()
  const values = new Set<NamedEnumValue['value']>()

  return entries.filter(({ name, value }) => {
    if (values.has(value) || names.has(name)) return false
    values.add(value)
    names.add(name)
    return true
  })
}

/**
 * Converts an `enum` schema into an `EnumSchemaNode`.
 */
export function convertEnum({ schema, name, nullable, type, parse }: ConvertContext): ast.SchemaNode {
  if (type === 'array') {
    return parse({ schema: normalizeArrayEnum(schema), name })
  }

  const nullInEnum = defined(schema.enum).includes(null)
  const isMember = createEnumMemberFilter(schema)
  const values = defined(schema.enum).filter(isMember)

  // drf-spectacular `NullEnum` ({ enum: [null] }) is just `null`. An empty enum node would
  // render as `never` (plugin-ts) / invalid `z.enum([])` (plugin-zod). Mirror the `const: null`
  // branch so it renders as a clean `null` (not `z.null().nullable()`).
  if (nullInEnum && values.length === 0) {
    return createNullNode(schema, name)
  }

  const enumNullable = nullable || nullInEnum || undefined
  const defaultValue = getDefault({ schema, nullable: enumNullable })
  const context = { schema, name, nullable: enumNullable, defaultValue }

  const uniqueValues = [...new Set(values)]
  const primitive = getEnumPrimitive(type, uniqueValues)
  const hasMemberLists = [...enumExtensionKeys, ...enumDescriptionKeys].some((key) => key in schema)
  if (!hasMemberLists && primitive === 'string') {
    return createNode(context, { type: 'enum', primitive, enumValues: uniqueValues })
  }

  const names = readMemberList<string | number>({ schema, keys: enumExtensionKeys, isMember })
  const descriptions = readMemberList<string>({ schema, keys: enumDescriptionKeys, isMember })
  // Pair each value with its name before duplicates go, so a later value keeps its own name.
  const entries = values.map((value, index) => ({ name: String(names[index] ?? value), value, primitive, description: descriptions[index] }))

  return createNode(context, { type: 'enum', primitive, namedEnumValues: removeDuplicates(entries) })
}

/**
 * Converts an `enum` with a handled `format` into a union of its literal values. A named enum node would rename
 * the exported type (`Status` becomes `StatusKey`), so the union keeps the name the format type had.
 */
export function convertFormattedEnum(context: ConvertContext): ast.SchemaNode {
  const { schema, nullable } = context
  const values = [...new Set(defined(schema.enum).filter(createEnumMemberFilter(schema)))]

  return createNode(
    { ...context, nullable: nullable || defined(schema.enum).includes(null) || undefined },
    {
      type: 'union',
      members: values.map((value) => ast.factory.createSchema({ type: 'enum', primitive: getPrimitiveType(typeof value), enumValues: [value] })),
    },
  )
}
