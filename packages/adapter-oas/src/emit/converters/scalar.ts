import { ast, Diagnostics } from '@kubb/kit'
import { SCHEMA_REF_PREFIX, enumDescriptionKeys, enumExtensionKeys, getFormatType, numericFormats } from '../../constants.ts'
import { isComponentSchema, pickExtensions } from '../../oas.ts'
import type { SchemaObject } from '../../types.ts'
import { createNode } from '../node.ts'
import type { ConvertContext } from '../parseSchema.ts'
import { resolveDateTypeValue } from '../schemaShape.ts'

/**
 * Normalizes malformed `{ type: 'array', enum: [...] }` schemas by moving enum values into items.
 *
 * This pattern violates the OpenAPI spec but appears in real specs. The fix moves enum values
 * from the array to its items sub-schema, so they are valid for downstream processing.
 *
 * @note A defensive measure for non-compliant specs.
 */
function normalizeArrayEnum(schema: SchemaObject): SchemaObject {
  const isItemsObject = typeof schema.items === 'object' && !Array.isArray(schema.items)
  const normalizedItems: SchemaObject = {
    ...(isItemsObject ? (schema.items as SchemaObject) : {}),
    enum: schema.enum,
  }
  const { enum: _enum, ...schemaWithoutEnum } = schema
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

/** Shared by number, integer and bigint nodes; the exclusive bounds keep only the OAS 3.1 numeric form. */
function getNumericConstraints(
  schema: SchemaObject,
): Pick<ast.NumberSchemaNode, 'min' | 'max' | 'exclusive' | 'exclusiveMinimum' | 'exclusiveMaximum' | 'multipleOf'> {
  const exclusiveMinimum = typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum : undefined
  const exclusiveMaximum = typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum : undefined
  const hasExclusive = exclusiveMinimum !== undefined || exclusiveMaximum !== undefined
  return {
    min: schema.minimum,
    max: schema.maximum,
    ...(hasExclusive && {
      exclusive: { ...(exclusiveMinimum !== undefined && { min: exclusiveMinimum }), ...(exclusiveMaximum !== undefined && { max: exclusiveMaximum }) },
    }),
    // shortcut: the pre-`exclusive` names, kept so plugins that read them keep working, remove them in Kubb v6.
    exclusiveMinimum,
    exclusiveMaximum,
    multipleOf: schema.multipleOf,
  }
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
function createEnumMemberFilter(schema: SchemaObject): (value: unknown) => boolean {
  const boundsApply = schema.enum!.some((value) => value !== null && isWithinBounds({ value, schema }))
  return (value) => value !== null && (!boundsApply || isWithinBounds({ value, schema }))
}

/**
 * Builds a `null` scalar node carrying the schema's documentation. Shared by the `const: null`
 * and the drf-spectacular `NullEnum` (`{ enum: [null] }`) branches, which render identically.
 */
export function createNullNode(schema: SchemaObject, name: string | null | undefined, nullable?: true): ast.SchemaNode {
  return ast.factory.createSchema({
    type: 'null',
    primitive: 'null',
    name,
    title: schema.title,
    description: schema.description,
    deprecated: schema.deprecated,
    nullable,
    format: schema.format,
    extensions: pickExtensions(schema),
  })
}

/**
 * Converts an OAS 3.1 `const` schema into a null scalar or a single-value `EnumSchemaNode`.
 */
export function convertConst(context: ConvertContext): ast.SchemaNode {
  const { schema, name } = context
  const constValue = schema.const

  if (constValue === null) {
    return createNullNode(schema, name)
  }

  return createNode(context, {
    type: 'enum',
    primitive: getPrimitiveType(typeof constValue),
    enumValues: [constValue as string | number | boolean],
  })
}

/** Converts a 64-bit integer into the type the `integerType` option gives it. */
function convertInt64(context: ConvertContext): ast.SchemaNode {
  return createNode(context, {
    type: context.options.integerType === 'bigint' ? 'bigint' : 'integer',
    primitive: 'integer',
    ...getNumericConstraints(context.schema),
  })
}

/** Converts a date or time format into the representation the `dateType` option gives it. */
function convertDate(context: ConvertContext, format: 'date-time' | 'date' | 'time'): ast.SchemaNode {
  const value = resolveDateTypeValue(context.options.dateType, format)
  if (format === 'date-time' && value !== 'date') {
    return createNode(context, { primitive: 'string', type: 'datetime', offset: value === 'stringOffset', local: value === 'stringLocal' })
  }

  return createNode(context, {
    primitive: 'string',
    type: format === 'date-time' ? 'date' : format,
    representation: value === 'date' ? 'date' : 'string',
  })
}

/**
 * Converts a format-annotated schema into a special-type `SchemaNode`. Only called once the
 * `format` rule's `match` has confirmed the format is handled (see `isHandledFormat`) and, for
 * a date-ish format, that `dateType` is not `false`.
 */
export function convertFormat(context: ConvertContext): ast.SchemaNode {
  const { schema, type } = context
  const format = schema.format!

  // A numeric format on a `type: 'string'` schema describes how the number is spelled, not that
  // the value is a number, so the declared type wins. The format stays on the node for plugins
  // that want to validate the digits.
  if (type === 'string' && numericFormats.has(format)) return convertString(context)
  if (format === 'int64' || format === 'uint64') return convertInt64(context)
  if (format === 'date-time' || format === 'date' || format === 'time') return convertDate(context, format)

  const specialType = getFormatType(format)
  if (specialType === 'blob') return convertBlob(context)
  if (specialType === 'number' || specialType === 'integer') return convertNumeric(context, specialType)
  if (specialType === 'string') {
    // A numeric schema keeps its type, such as `type: integer, format: duration` in seconds.
    if (type === 'integer' || type === 'number') return convertNumeric(context, type)
    // Keeps `format` on the node, plus `minLength`, `maxLength` and `pattern`.
    return convertString(context)
  }

  const hasLength = specialType === 'url' || specialType === 'uuid' || specialType === 'email'

  return createNode(context, {
    primitive: 'string',
    type: specialType as Exclude<ast.ScalarSchemaType, 'blob'>,
    ...(hasLength ? { min: schema.minLength, max: schema.maxLength } : {}),
  })
}

/**
 * Primitive of an enum's members. Without a `type`, the values decide: `{ enum: [0, 1] }` is a number enum.
 */
function getEnumPrimitive(type: string | undefined, values: Array<string | number | boolean>): 'number' | 'boolean' | 'string' {
  if (type === 'boolean') return 'boolean'
  if (type === 'number' || type === 'integer') return 'number'
  if (type !== undefined || values.length === 0) return 'string'
  if (values.every((value) => typeof value === 'boolean')) return 'boolean'
  if (values.every((value) => typeof value === 'number')) return 'number'

  return 'string'
}

/**
 * Converts an `enum` schema into an `EnumSchemaNode`.
 */
export function convertEnum({ schema, name, nullable, type, parse }: ConvertContext): ast.SchemaNode {
  if (type === 'array') {
    return parse({ schema: normalizeArrayEnum(schema), name })
  }

  const nullInEnum = schema.enum!.includes(null)
  const isMember = createEnumMemberFilter(schema)
  const filteredValues = schema.enum!.filter(isMember) as Array<string | number | boolean>

  // drf-spectacular `NullEnum` ({ enum: [null] }) is just `null`. An empty enum node would
  // render as `never` (plugin-ts) / invalid `z.enum([])` (plugin-zod). Mirror the `const: null`
  // branch so it renders as a clean `null` (not `z.null().nullable()`).
  if (nullInEnum && filteredValues.length === 0) {
    return createNullNode(schema, name)
  }

  const enumNullable = nullable || nullInEnum || undefined
  const enumDefault = schema.default === null && enumNullable ? undefined : schema.default
  const uniqueValues = [...new Set(filteredValues)]
  const primitive = getEnumPrimitive(type, uniqueValues)

  const ctx = { schema, name, nullable: enumNullable as true | undefined, defaultValue: enumDefault }

  const extensionKey = enumExtensionKeys.find((key) => key in schema)
  const descriptionKey = enumDescriptionKeys.find((key) => key in schema)
  if (!extensionKey && !descriptionKey && primitive === 'string') {
    return createNode(ctx, { type: 'enum', primitive, enumValues: uniqueValues })
  }

  // Names and descriptions run parallel to `enum`, so drop the slots of the removed values to keep each name with its value.
  const memberSlots = (list: unknown) => (Array.isArray(list) ? list.filter((_, index) => isMember(schema.enum![index])) : undefined)
  const rawEnumNames = extensionKey ? (memberSlots((schema as Record<string, unknown>)[extensionKey]) as Array<string | number> | undefined) : undefined
  const rawEnumDescriptions = descriptionKey ? (memberSlots((schema as Record<string, unknown>)[descriptionKey]) as Array<string> | undefined) : undefined
  const seenNames = new Set<string>()
  const seenValues = new Set<string | number | boolean>()

  return createNode(ctx, {
    type: 'enum',
    primitive,
    // Pair each value with its name before duplicates go, so a later value keeps its own name.
    namedEnumValues: filteredValues
      .map((value, index) => ({
        name: String(rawEnumNames?.[index] ?? value),
        value,
        primitive,
        description: rawEnumDescriptions?.[index],
      }))
      .filter((entry) => {
        if (seenValues.has(entry.value) || seenNames.has(entry.name)) return false
        seenValues.add(entry.value)
        seenNames.add(entry.name)
        return true
      }),
  })
}

/**
 * Converts an `enum` with a handled `format` into a union of its literal values. A named enum node would rename
 * the exported type (`Status` becomes `StatusKey`), so the union keeps the name the format type had.
 */
export function convertFormattedEnum(context: ConvertContext): ast.SchemaNode {
  const { schema, nullable } = context
  const values = [...new Set(schema.enum!.filter(createEnumMemberFilter(schema)))] as Array<string | number | boolean>

  return createNode(
    { ...context, nullable: nullable || schema.enum!.includes(null) || undefined },
    {
      type: 'union',
      members: values.map((value) => ast.factory.createSchema({ type: 'enum', primitive: getPrimitiveType(typeof value), enumValues: [value] })),
    },
  )
}

function getStringContent({ schema, parse }: ConvertContext): Pick<ast.StringSchemaNode, 'content'> {
  const { contentMediaType: mediaType, contentEncoding: encoding, contentSchema } = schema
  if (mediaType === undefined && encoding === undefined && !contentSchema) return {}
  return {
    content: {
      ...(mediaType !== undefined && { mediaType }),
      ...(encoding !== undefined && { encoding }),
      ...(contentSchema && { schema: parse({ schema: contentSchema as SchemaObject }) }),
    },
  }
}

/**
 * Converts a `type: 'string'` schema into a `StringSchemaNode`.
 */
export function convertString(context: ConvertContext): ast.SchemaNode {
  const { schema } = context

  return createNode(context, {
    type: 'string',
    primitive: 'string',
    min: schema.minLength,
    max: schema.maxLength,
    pattern: schema.pattern,
    ...getStringContent(context),
  })
}

/** Converts a binary schema into a `BlobSchemaNode`, keeping `contentMediaType` and `contentEncoding`. */
export function convertBlob(context: ConvertContext): ast.SchemaNode {
  return createNode(context, { type: 'blob', primitive: 'string', ...getStringContent(context) })
}

/**
 * Converts a `type: 'number'` or `type: 'integer'` schema.
 */
export function convertNumeric(context: ConvertContext, type: 'number' | 'integer'): ast.SchemaNode {
  return createNode(context, {
    type,
    primitive: type,
    ...getNumericConstraints(context.schema),
  })
}

/**
 * Infers the type of a schema without `type` from its keywords: `string` from `contentMediaType`,
 * `contentSchema`, `minLength`, `maxLength`, or `pattern`, and `number` from `minimum` or `maximum`.
 * Content keywords do not count next to an `enum`.
 */
export function inferType(schema: SchemaObject): 'string' | 'number' | undefined {
  const hasContent = !schema.enum?.length && (schema.contentMediaType !== undefined || schema.contentSchema !== undefined)
  const hasStringKeyword = schema.minLength !== undefined || schema.maxLength !== undefined || schema.pattern !== undefined
  if (hasContent || hasStringKeyword) return 'string'

  return schema.minimum !== undefined || schema.maximum !== undefined ? 'number' : undefined
}

/**
 * Converts a schema without `type` to the type {@link inferType} reads from its keywords, and reports
 * `KUBB_INFERRED_TYPE` naming the schema.
 */
export function convertInferred(context: ConvertContext): ast.SchemaNode {
  const { schema, name, document } = context
  const type = inferType(schema) ?? 'string'
  const isComponent = isComponentSchema({ document, name, schema })
  const subject = isComponent ? `Schema "${name}"` : name ? `Inline schema "${name}"` : 'An inline schema'

  Diagnostics.report({
    code: Diagnostics.code.inferredType,
    severity: 'warning',
    message: `${subject} has no \`type\`, so Kubb reads it as a ${type} from its keywords.`,
    help: `Add \`type: ${type}\` to the schema.`,
    ...(isComponent && { location: { kind: 'schema', pointer: `${SCHEMA_REF_PREFIX}${name}` } }),
  })

  return type === 'string' ? convertString(context) : convertNumeric(context, 'number')
}
