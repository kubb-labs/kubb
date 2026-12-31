import { getFormatType, specialCasedFormats, structuralKeys } from './keywords.ts'
import { isReference } from './schema-checks.ts'
import type { ReferenceObject, SchemaObject } from './schema-object.ts'
import type { DateOnlyTypeValue, DateTimeTypeValue, ParserOptions } from './parser-options.ts'

/**
 * Whether `format` maps to a dedicated type; `false` is what `KUBB_UNSUPPORTED_FORMAT` flags.
 */
export function isHandledFormat(format: string): boolean {
  return getFormatType(format) !== undefined || specialCasedFormats.has(format)
}

/**
 * Resolves the `dateType` option down to the value for one format. The scalar form of
 * `dateType` applies to every format; the object form picks `dateTime`/`date`/`time`
 * individually and defaults an omitted key to `'string'`.
 */
export function resolveDateTypeValue(dateType: ParserOptions['dateType'], format: 'date-time' | 'date' | 'time'): DateTimeTypeValue | DateOnlyTypeValue {
  if (typeof dateType !== 'object' || dateType === null) {
    return dateType
  }

  const key = format === 'date-time' ? 'dateTime' : format
  return dateType[key] ?? 'string'
}

/**
 * Reads schema examples as an array. OAS 3.1 uses an `examples` array, but specs (including ones
 * labeled 3.1) still use the singular OAS 3.0 `example`, which the upgrader only converts on the
 * 3.0 -> 3.1 hop. Normalize both into one array so the AST node exposes only `examples`.
 */
export function extractExamples(schema: SchemaObject): Array<unknown> | undefined {
  if (Array.isArray(schema.examples)) return schema.examples
  return schema.example !== undefined ? [schema.example] : undefined
}

/**
 * Whether the schema and its inline `allOf` members hold more than one distinct `pattern`. A value must match every one.
 */
export function hasSeveralPatterns(schema: SchemaObject): boolean {
  const members = (schema.allOf ?? []) as Array<SchemaObject | ReferenceObject>
  const patterns = [schema, ...members].map((item) => (isReference(item) ? undefined : item.pattern)).filter((pattern) => pattern !== undefined)

  return new Set(patterns).size > 1
}

function hasStructuralKeywords(fragment: SchemaObject): boolean {
  return Object.keys(fragment).some((key) => structuralKeys.has(key as 'properties'))
}

/**
 * Flattens a keyword-only `allOf` into its parent schema.
 *
 * Only flattens when every member is a plain fragment, with no `$ref` and no structural keywords
 * (see `structuralKeys`). Outer schema values take precedence over fragment values. Returns the
 * original schema unchanged when flattening is unsafe.
 *
 * @example
 * ```ts
 * flattenSchema({ allOf: [{ description: 'A pet' }], type: 'object', properties: {} })
 * // { type: 'object', properties: {}, description: 'A pet' }
 * flattenSchema({ allOf: [{ $ref: '#/components/schemas/Pet' }] })
 * // returned unchanged, contains a $ref
 * ```
 */
export function flattenSchema(schema: SchemaObject): SchemaObject {
  if (!schema.allOf?.length) return schema

  const allOfFragments = schema.allOf as Array<SchemaObject>
  if (allOfFragments.some((item) => isReference(item))) return schema
  if (allOfFragments.some(hasStructuralKeywords)) return schema
  // A node holds only one `pattern`, so several patterns stay an intersection.
  if (hasSeveralPatterns(schema)) return schema

  // Destructure `allOf` out instead of `delete merged.allOf`: a `delete` transitions the freshly
  // spread object into V8 dictionary (slow) mode, and this runs per `allOf` schema during parsing.
  const { allOf: _allOf, ...rest } = schema
  const merged: Record<string, unknown> = rest

  for (const fragment of allOfFragments) {
    for (const [key, value] of Object.entries(fragment)) {
      // A `null` on the schema, such as `default: null`, is a value and stays.
      if (merged[key] === undefined) merged[key] = value
    }
  }

  return merged
}
