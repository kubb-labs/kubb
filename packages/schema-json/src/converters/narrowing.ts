import { isKeyOf, isObject } from '@internals/utils'
import type { ast } from '@kubb/kit'
import { getFormatType, lengthKeys, metaDataKeys, narrowingKeys, numericFormats, numericKeys, stringKeys } from '../schema/keywords.ts'
import { isReference } from '../schema/schema-checks.ts'
import type { Refs } from '../context/refs.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import type { ConvertContext } from '../context/convert-context.ts'

/** The keywords a format node keeps, by the type `getFormatType` gives the format. */
const keptByFormatType = {
  email: lengthKeys,
  url: lengthKeys,
  uuid: lengthKeys,
  number: numericKeys,
  integer: numericKeys,
} as const satisfies Record<string, ReadonlySet<string>>

const narrowableTypes = new Set(['string', 'number', 'integer', 'array'])

/** Keywords that make a schema a composition or a fixed set of values. */
const compositionKeys = new Set(['allOf', 'anyOf', 'oneOf', 'not', 'enum', 'const'])

/** The parser reads these into `conditionals` from the schema it was called with, so a merged copy leaves them out. */
export const conditionalKeys = new Set(['if', 'then', 'else', 'dependentRequired', 'dependentSchemas'])

/**
 * Keywords that describe a schema or conditionally constrain it, but add no structure.
 */
export const annotationKeys = new Set([...metaDataKeys, 'if', 'then', 'else'])

/** Spellings of one keyword: any of them next to a `$ref` replaces all of the target's. */
const spellings: Array<ReadonlyArray<string>> = [
  ['example', 'examples'],
  ['nullable', 'x-nullable'],
]

/**
 * Follows `member` through aliases to a plain string, number or array target, checks that every keyword next to it
 * can merge, and parses the merge once per target and keywords. A target already being parsed keeps the reference.
 */
export function parseNarrowed({
  member,
  keywords,
  name,
  parse,
  refs,
}: Pick<ConvertContext, 'name' | 'parse' | 'refs'> & { member: unknown; keywords: SchemaObject }): ast.SchemaNode | undefined {
  const usage = Object.entries(keywords).filter(([key]) => !conditionalKeys.has(key))
  if (!usage.some(([key]) => narrowingKeys.has(key))) return undefined

  const { ref, target } = resolveAlias({ member, refs, bareOnly: true })
  if (!isNarrowable(target)) return undefined

  const format = keywords.format ?? target.format
  if (!usage.every(([key, value]) => canMerge({ target, format, key, value }))) return undefined

  const parseMerged = () => parse({ schema: mergeKeywords({ target, usage }), name })
  if (!ref) return parseMerged()

  return refs.resolveMergedNode(ref, JSON.stringify([ref, name ?? null, usage]), parseMerged)
}

/**
 * Follows aliases, schemas that are only a `$ref`, to the schema they end at. `ref` is the last `$ref` in the chain.
 * With `bareOnly`, a `$ref` with keywords of its own ends the walk, since an alias adds no keywords of its own.
 * `report` makes a `$ref` that does not resolve a diagnostic.
 */
export function resolveAlias({
  member,
  refs,
  bareOnly = false,
  report = false,
}: {
  member: unknown
  refs: Refs
  bareOnly?: boolean | undefined
  report?: boolean | undefined
}): {
  ref: string | undefined
  target: unknown
} {
  const seen = new Set<string>()
  let ref: string | undefined
  let target = member
  while (isReference(target) && !seen.has(target.$ref)) {
    if (bareOnly && Object.keys(target).length > 1) break
    ref = target.$ref
    seen.add(ref)
    target = refs.resolve(ref, { report })
  }

  return { ref, target }
}

/** Whether the target is one plain string, number or array schema. */
function isNarrowable(target: unknown): target is SchemaObject {
  if (!target || typeof target !== 'object' || isReference(target)) return false
  if (Object.keys(target).some((key) => compositionKeys.has(key))) return false
  const { type } = target as SchemaObject
  const types = (Array.isArray(type) ? type : [type]).filter((entry) => entry !== 'null')

  const [only] = types

  // A schema without `type` leaves one `undefined` entry.
  return types.length === 1 && only !== undefined && narrowableTypes.has(only)
}

/** Whether a keyword next to a `$ref` replaces the target's: an annotation, `nullable` or an `x-` extension. */
function isOverride(key: string): boolean {
  return annotationKeys.has(key) || key === 'nullable' || key.startsWith('x-')
}

/** Whether a keyword next to a `$ref` merges into the target without changing how the merge parses as `format`. */
function canMerge({ target, format, key, value }: { target: SchemaObject; format: unknown; key: string; value: unknown }): boolean {
  if (isOverride(key)) return true
  // A format node drops the keywords it does not keep, such as `pattern` on an email.
  if (typeof format === 'string' && key !== 'format' && !formatKeeps({ format, type: target.type }).has(key)) return false
  const own = isObject(target) ? target[key] : undefined
  if (own !== undefined) return own === value
  // A new `format` parses the merge as that format, whose node can drop the target's other keywords, such as `pattern`.
  if (key === 'format') return target.type === 'string' && Object.keys(target).every((targetKey) => targetKey === 'type' || isOverride(targetKey))

  return narrowingKeys.has(key)
}

/** The keywords the node for `format` on a `type` schema keeps, matching what `convertFormat` builds. */
function formatKeeps({ format, type }: { format: string; type: SchemaObject['type'] }): ReadonlySet<string> {
  if (type === 'string' && numericFormats.has(format)) return stringKeys
  const formatType = format === 'int64' || format === 'uint64' ? 'integer' : getFormatType(format)
  if (formatType === 'string') return type === 'integer' || type === 'number' ? numericKeys : stringKeys

  return formatType !== undefined && isKeyOf(keptByFormatType, formatType) ? keptByFormatType[formatType] : new Set()
}

/** The target with the keywords next to a `$ref` on top. */
function mergeKeywords({ target, usage }: { target: SchemaObject; usage: Array<[string, unknown]> }): SchemaObject {
  const keys = new Set(usage.map(([key]) => key))
  const replaced = new Set(spellings.filter((group) => group.some((key) => keys.has(key))).flat())
  const kept = Object.entries(target).filter(([key]) => !replaced.has(key))

  return Object.fromEntries([...kept, ...usage]) as SchemaObject
}
