import { ast } from '@kubb/kit'
import { arrayKeywords } from '../schema/keywords.ts'
import type { ParseFn } from '../schema/convert-context.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { acceptAnyValue } from './not.ts'

type Conditional = NonNullable<ast.SchemaNode['conditionals']>[number]

// The key lists of the presence checks `requireKeys` builds, so two entries that check the same keys compare equal.
const presenceKeys = new WeakMap<ast.SchemaNode, string>()

function isKeyList(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === 'string')
}

/**
 * Builds a check that a value has all of `keys`.
 */
function requireKeys(keys: Array<string>): ast.SchemaNode {
  const unknown = ast.factory.createSchema({ type: ast.schema.types.unknown })
  const node = ast.factory.createSchema({
    type: ast.schema.types.object,
    primitive: 'object',
    properties: keys.map((name) => ast.factory.createProperty({ name, required: true, schema: unknown })),
  })
  presenceKeys.set(node, keys.join('\0'))

  return node
}

/**
 * The keys an entry checks for presence, or `undefined` when a branch checks more than presence and the entry is always kept.
 */
function getPresenceKey({ if: condition, then: thenNode, else: elseNode }: Conditional): string | undefined {
  const keys = [condition, thenNode, elseNode].map((branch) => (branch ? presenceKeys.get(branch) : ''))

  return keys.includes(undefined) ? undefined : keys.join('\n')
}

/**
 * Converts the subschema of an `if`, `then`, `else` or `dependentSchemas` entry, or gives `undefined` when there is none.
 */
function toBranch(value: unknown, parse: ParseFn): ast.SchemaNode | undefined {
  // A boolean schema is a branch too: `then: false` fails every value that reaches it.
  if (typeof value === 'boolean') return acceptAnyValue(parse({ schema: value }))
  if (!value || typeof value !== 'object') return undefined

  const { required, type, ...rest } = value as SchemaObject
  // A subschema with only `required`, such as `{ required: ['postalCode'] }`, would otherwise parse as `unknown`.
  const hasOnlyRequired = (type === undefined || type === 'object') && !Object.keys(rest).length
  if (hasOnlyRequired && Array.isArray(required) && required.length) return requireKeys(required)

  // As a type, array keywords without `type` infer nothing. A branch checks the value, so they count there.
  const isArrayCheck = type === undefined && arrayKeywords.some((key) => rest[key] !== undefined)
  return acceptAnyValue(parse({ schema: (isArrayCheck ? { ...value, type: 'array' } : value) as SchemaObject }))
}

function convertIf(schema: SchemaObject, parse: ParseFn): Array<Conditional> {
  const condition = toBranch(schema.if, parse)
  if (!condition) return []
  const thenNode = toBranch(schema.then, parse)
  const elseNode = toBranch(schema.else, parse)

  return [{ if: condition, ...(thenNode && { then: thenNode }), ...(elseNode && { else: elseNode }) }]
}

function convertDependentRequired({ dependentRequired }: SchemaObject): Array<Conditional> {
  if (!dependentRequired || typeof dependentRequired !== 'object') return []

  return Object.entries(dependentRequired).flatMap(([key, required]) => (isKeyList(required) ? [{ if: requireKeys([key]), then: requireKeys(required) }] : []))
}

function convertDependentSchemas({ dependentSchemas }: SchemaObject, parse: ParseFn): Array<Conditional> {
  if (!dependentSchemas || typeof dependentSchemas !== 'object') return []

  return Object.entries(dependentSchemas).flatMap(([key, dependent]) => {
    const thenNode = toBranch(dependent, parse)
    return thenNode ? [{ if: requireKeys([key]), then: thenNode }] : []
  })
}

/**
 * Adds the `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` of each source to `node` as `conditionals`.
 */
export function addConditionals({ node, sources, parse }: { node: ast.SchemaNode; sources: Array<SchemaObject>; parse: ParseFn }): ast.SchemaNode {
  const existing = node.conditionals ?? []
  // A collapsed one-member `allOf` already carries the conditionals of its member, so a repeated entry is skipped.
  const existingKeys = new Set(existing.map(getPresenceKey))
  const added = sources
    .flatMap((source) => [...convertIf(source, parse), ...convertDependentRequired(source), ...convertDependentSchemas(source, parse)])
    .filter((entry) => {
      const key = getPresenceKey(entry)
      return key === undefined || !existingKeys.has(key)
    })

  return added.length ? { ...node, conditionals: [...existing, ...added] } : node
}
