import { ast, Diagnostics } from '@kubb/kit'
import { getFormatType, numericFormats } from '../constants.ts'
import { isNamedSchema, pickExtensions } from '../schema.ts'
import type { SchemaObject } from '../types.ts'
import { createNode } from '../node.ts'
import type { ConvertContext } from '../parseSchema.ts'
import { resolveDateTypeValue } from '../schemaShape.ts'

/** Shared by number, integer and bigint nodes; the exclusive bounds keep only the OAS 3.1 numeric form. */
export function getNumericConstraints(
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
  const { schema, name, definitions, refs } = context
  const type = inferType(schema) ?? 'string'
  const isNamed = isNamedSchema({ definitions, name, schema })
  const subject = isNamed ? `Schema "${name}"` : name ? `Inline schema "${name}"` : 'An inline schema'

  Diagnostics.report({
    code: Diagnostics.code.inferredType,
    severity: 'warning',
    message: `${subject} has no \`type\`, so Kubb reads it as a ${type} from its keywords.`,
    help: `Add \`type: ${type}\` to the schema.`,
    ...(isNamed && { location: { kind: 'schema', pointer: `${refs.schemaPrefix}${name}` } }),
  })

  return type === 'string' ? convertString(context) : convertNumeric(context, 'number')
}
