import type { ast } from '@kubb/kit'
import { enumExtensionKeys, getFormatType } from '../constants.ts'
import { isBinary, isReference } from '../oas.ts'
import type { Refs } from '../refs.ts'
import type { AdapterOasResolvedOptions, Document, SchemaObject } from '../types.ts'
import { convertAllOf, convertMultiType, convertNarrowedAllOf, convertNarrowedRef, convertNot, convertRef, convertUnion } from './converters/composition.ts'
import {
  convertBlob,
  convertConst,
  convertEnum,
  convertFormat,
  convertFormattedEnum,
  convertNumeric,
  convertString,
  createNullNode,
} from './converters/scalar.ts'
import { convertArray, convertObject, convertTuple } from './converters/structural.ts'
import { createNode } from './createNode.ts'
import { isHandledFormat, resolveDateTypeValue } from './schemaShape.ts'
import type { ParserOptions } from '../parserOptions.ts'

/**
 * Recurses into a nested schema. Converters call this instead of capturing the parser closure,
 * so each converter stays a standalone function.
 */
export type ParseFn = (entry: { schema: SchemaObject | boolean; name?: string | null }) => ast.SchemaNode

/**
 * Everything a converter receives: the per-schema derivations plus the parser instance's
 * recursion seam, document, `$ref` service and collision renames.
 */
export type ConvertContext = {
  schema: SchemaObject
  name: string | null | undefined
  nullable: true | undefined
  defaultValue: unknown
  /** First non-`null` entry of an OAS 3.1 multi-type array, or the plain `type`. */
  type: string | undefined
  options: ParserOptions
  discriminatorMode: AdapterOasResolvedOptions['discriminator']
  parse: ParseFn
  document: Document
  refs: Refs
  renames?: ReadonlyMap<string, string>
}

/**
 * One entry in the ordered schema rule table: a predicate paired with a converter. `match`
 * fully decides whether this rule owns the context, so `convert` always produces a node.
 */
export type SchemaRule = {
  /**
   * Returns `true` when this rule is responsible for the given context.
   */
  match: (context: ConvertContext) => boolean
  /**
   * Produces a node for the context.
   */
  convert: (context: ConvertContext) => ast.SchemaNode
}

/**
 * Whether the `format` rule owns the schema: a handled format, and for a date format a `dateType` that is not `false`.
 */
function matchesFormat({ schema, options }: ConvertContext): boolean {
  if (!schema.format) return false
  if (schema.format === 'date-time' || schema.format === 'date' || schema.format === 'time')
    return resolveDateTypeValue(options.dateType, schema.format) !== false
  return isHandledFormat(schema.format)
}

/**
 * Whether the format prints as a plain `string` or `number`, so narrowing it to literal values cannot break callers.
 * `Date`, `bigint` and `Blob` outputs keep the format.
 */
function formatPrintsPlainType({ schema, options, type }: ConvertContext): boolean {
  const format = schema.format!
  if (format === 'date-time' || format === 'date' || format === 'time') return resolveDateTypeValue(options.dateType, format) !== 'date'
  if ((format === 'int64' || format === 'uint64') && type !== 'string') return options.integerType !== 'bigint'
  return getFormatType(format) !== 'blob'
}

/**
 * Ordered schema rule table. Order is significant: composition keywords (`not`, `$ref`, `allOf`,
 * `oneOf`/`anyOf`) take precedence over `const` (except a `$ref` with a sibling `const`, where the
 * `const` wins), which takes precedence over a genuine OAS 3.1 multi-type array (more than one
 * non-`null` type), which takes precedence over `format`/`type`.
 * A multi-type array must split into its per-type members before `format` runs, otherwise
 * `format` collapses the whole schema to one type (e.g. `type: ['null', 'integer', 'string'],
 * format: 'int32'` would drop `string` and emit just `integer`); each split-off member still
 * carries the original `format` and re-enters this table, so `format` still applies per member.
 * The first matching rule that produces a node wins. See {@link SchemaRule} for the
 * match/convert/fall-through contract.
 */
export const schemaRules: Array<SchemaRule> = [
  // `not: true` rejects every value. `not: false` rejects none, so it is left out.
  { match: ({ schema }) => schema.not === true || (typeof schema.not === 'object' && schema.not !== null), convert: convertNot },
  {
    match: ({ schema }) => isReference(schema) && !('const' in schema && schema.const !== undefined),
    convert: (context) => convertNarrowedRef(context) ?? convertRef(context),
  },
  { match: ({ schema }) => !!schema.allOf?.length, convert: (context) => convertNarrowedAllOf(context) ?? convertAllOf(context) },
  { match: ({ schema }) => !!(schema.oneOf?.length || schema.anyOf?.length), convert: convertUnion },
  { match: ({ schema }) => 'const' in schema && schema.const !== undefined, convert: convertConst },
  { match: ({ schema }) => Array.isArray(schema.type) && schema.type.filter((t) => t !== 'null').length > 1, convert: convertMultiType },
  {
    // A formatted enum keeps its values as a union of literals, so its type keeps its name. With `x-enumNames`
    // or `x-enum-varnames` it becomes a named enum, the same as an enum without a `format`.
    match: (ctx) => ctx.type !== 'array' && !!ctx.schema.enum?.some((value) => value !== null) && matchesFormat(ctx) && formatPrintsPlainType(ctx),
    convert: (ctx) => (enumExtensionKeys.some((key) => key in ctx.schema) ? convertEnum(ctx) : convertFormattedEnum(ctx)),
  },
  { match: matchesFormat, convert: convertFormat },
  { match: ({ schema }) => isBinary(schema), convert: convertBlob },
  {
    match: ({ schema, type }) => !type && !schema.enum?.length && (schema.contentMediaType !== undefined || schema.contentSchema !== undefined),
    convert: convertString,
  },
  {
    match: ({ schema, type }) => !type && (schema.minLength !== undefined || schema.maxLength !== undefined || schema.pattern !== undefined),
    convert: convertString,
  },
  {
    match: ({ schema, type }) => !type && (schema.minimum !== undefined || schema.maximum !== undefined),
    convert: (ctx) => convertNumeric(ctx, 'number'),
  },
  { match: ({ schema }) => !!schema.enum?.length, convert: convertEnum },
  {
    match: ({ schema, type }) =>
      type === 'object' || !!schema.properties || !!schema.additionalProperties || 'patternProperties' in schema || 'propertyNames' in schema,
    convert: convertObject,
  },
  { match: ({ schema }) => 'prefixItems' in schema, convert: convertTuple },
  { match: ({ schema, type }) => type === 'array' || 'items' in schema, convert: convertArray },
  { match: ({ type }) => type === 'string', convert: convertString },
  { match: ({ type }) => type === 'number', convert: (ctx) => convertNumeric(ctx, 'number') },
  { match: ({ type }) => type === 'integer', convert: (ctx) => convertNumeric(ctx, 'integer') },
  { match: ({ type }) => type === 'boolean', convert: (ctx) => createNode(ctx, { type: 'boolean', primitive: 'boolean' }) },
  { match: ({ type }) => type === 'null', convert: ({ schema, name, nullable }) => createNullNode(schema, name, nullable) },
]
