import { memo } from '@internals/utils'
import { refTarget } from '../nodes/node-kinds.ts'
import { narrowSchema } from '../nodes/guards.ts'
import { createSchema, type RefSchemaNode, type SchemaNode } from '../nodes/schema.ts'

/**
 * Returns the last segment of a `$ref` pointer, for example `'Pet'` for `#/components/schemas/Pet`.
 * The segment is decoded like the pointer resolver does: percent-escapes first, then `~1` and `~0`
 * (RFC 6901), so `a~1b~0c` names the component `a/b~c`.
 */
export function refName(ref: string): string {
  return memo(refNames, ref, () => {
    const segment = ref.split('/').at(-1) ?? ref
    let decoded = segment

    try {
      decoded = decodeURIComponent(segment)
    } catch {
      // A stray `%` is not a valid escape, so the segment is already the literal name.
    }

    return decoded.replaceAll('~1', '/').replaceAll('~0', '~')
  })
}

// Every plugin resolves the same refs on every visit; the limit only bounds a long-running host.
const refNames = memo.create<string, string>({ max: 100_000 })

/**
 * Resolves the emitted name of the schema a ref node points at. Prefers `targetName` (set when
 * the referenced schema was renamed, e.g. to break a collision), then the last segment of `ref`,
 * then `name`, then the name of the target.
 *
 * Returns `null` for non-ref nodes or when no name resolves.
 *
 * @example
 * `resolveRefName({ kind: 'Schema', type: 'ref', ref: '#/components/schemas/Pet' }) // 'Pet'`
 *
 * @example Collision-renamed target
 * `resolveRefName({ kind: 'Schema', type: 'ref', ref: '#/components/schemas/Order', targetName: 'OrderSchema' }) // 'OrderSchema'`
 */
export function resolveRefName(node: SchemaNode | null | undefined): string | null {
  if (!node || node.type !== 'ref') return null
  if (node.targetName) return node.targetName
  if (node.ref) return refName(node.ref)

  return node.name ?? node[refTarget]?.name ?? null
}

/**
 * The schema a ref points at, one step further, so the target can be a ref too. Gives `undefined`
 * for an unresolved or circular ref, and for any other node.
 *
 * @example
 * ```ts
 * const target = getTarget(node) ?? node
 * ```
 */
export function getTarget(node: SchemaNode | null | undefined): SchemaNode | undefined {
  return node?.type === 'ref' ? node[refTarget] : undefined
}

/**
 * Follows a resolved ref chain to its target schema. Returns an unresolved or cyclic ref as is.
 *
 * @example
 * ```ts
 * const target = resolveRef(refSchema)
 * ```
 */
export function resolveRef(node: SchemaNode): SchemaNode {
  const seen = new WeakSet<SchemaNode>()
  let current = node
  let target = getTarget(current)
  while (target && !seen.has(current)) {
    seen.add(current)
    current = target
    target = getTarget(current)
  }
  return current
}

/** Fields of a ref node that describe the ref itself, so they never override the resolved schema. */
const REF_OWN_KEYS: ReadonlySet<string> = new Set(['kind', 'type', 'name', 'ref'])

/**
 * Merges a ref node with its resolved schema, giving the fields set at the usage site precedence.
 *
 * Every field on the ref except `kind`, `type`, `name`, and `ref` overrides the same field
 * of the target (for example `description`, `nullable`, `readOnly`, `deprecated`). Fields
 * left `undefined` on the ref do not shadow the target. A ref without a target is returned as is.
 *
 * @example
 * ```ts
 * const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', description: 'A pet', schema: petSchema })
 * mergeRefWithSchema(ref) // petSchema's fields with description 'A pet'
 * ```
 */
function mergeRefWithSchema(node: RefSchemaNode): SchemaNode {
  const target = getTarget(node)
  if (!target) return node

  const merged: Record<string, unknown> = { ...target }
  for (const key of Object.keys(node)) {
    const value = (node as Record<string, unknown>)[key]
    if (value !== undefined && !REF_OWN_KEYS.has(key)) merged[key] = value
  }

  return merged as SchemaNode
}

/**
 * Returns `true` when a schema is a bare ref without modifiers, metadata, or omit keys.
 *
 * Modifiers inherited from the resolved schema are included in the check because a ref emits the
 * referenced schema variable with those modifiers already applied.
 */
export function isBareRef(node: SchemaNode | null | undefined, keysToOmit?: Array<string> | null): boolean {
  if (!node || node.type !== 'ref') return false

  const meta = mergeRefWithSchema(node)

  return !meta.nullable && !meta.optional && !meta.nullish && meta.default === undefined && !meta.description && !meta.examples?.length && !keysToOmit?.length
}

/** A resolved ref merged with its target schema, so usage-site fields such as `description` win. Other nodes come back unchanged. */
export function mergeSchema(node: SchemaNode): SchemaNode {
  const ref = narrowSchema(node, 'ref')
  return ref && getTarget(ref) ? createSchema(mergeRefWithSchema(ref)) : node
}

/**
 * The name a ref points at. A `$ref` string gives its last segment: `'#/components/schemas/Pet'` gives `'Pet'`.
 * A ref node gives its `targetName` first, so pass the node, not `node.ref`, to respect a renamed target. Other nodes give `null`.
 */
export function getName(ref: string): string
export function getName(node: SchemaNode | null | undefined): string | null
export function getName(input: string | SchemaNode | null | undefined): string | null {
  return typeof input === 'string' ? refName(input) : resolveRefName(input)
}
