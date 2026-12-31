import { hash } from 'node:crypto'
import { memo } from '@internals/utils'
import { ast } from '@kubb/ast'
import { defineMacro } from './define-macro.ts'
import type { SchemaNode } from '@kubb/ast'

/**
 * Drops members that repeat an earlier one, ignoring the source `pointer` and vendor `extensions` so equal schemas from
 * different places in the spec still match.
 */
function dedupeMembers(members: Array<SchemaNode>): Array<SchemaNode> {
  const seen = new Set<string>()
  const keys = memo.create<object, string>({ weak: true })

  function key(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined'
    if (value instanceof Date) return key(value.toJSON())
    return memo(keys, value, () => {
      // A ref node's `ref` pointer already identifies its target, so hashing its resolved `schema` as
      // well only walks the same component graph again for every union that references it. The `kind`
      // check keeps plain data under `default` or `examples` hashed in full.
      const node = value as Partial<SchemaNode>
      const isSchema = node.kind === ast.node.kinds.schema
      const skipsSchema = isSchema && node.type === ast.schema.types.ref && typeof node.ref === 'string'
      // Hash each shared subtree once instead of expanding resolved refs into a giant string.
      const entries = Array.isArray(value)
        ? value.map(key)
        : Object.entries(value)
            .filter(([name, child]) => name !== 'pointer' && child !== undefined && !(isSchema && name === 'extensions') && !(skipsSchema && name === 'schema'))
            .map(([name, child]) => [name, key(child)])
      return hash('sha256', JSON.stringify([Array.isArray(value), entries]))
    })
  }

  return members.filter((member) => {
    const memberKey = key(member)
    if (seen.has(memberKey)) return false
    seen.add(memberKey)

    return true
  })
}

/**
 * Removes union members that repeat an earlier one. Enum members next to a broader scalar, such as
 * `anyOf: [string, enum]`, are kept so the known values survive in the generated code.
 *
 * @example
 * ```ts
 * const next = ast.macro.apply(unionSchema, [macroDedupeUnion], { depth: 'shallow' })
 * ```
 */
export const macroDedupeUnion: ast.Macro = defineMacro({
  name: 'dedupe-union',
  schema(node) {
    const unionNode = ast.schema.narrow(node, ast.schema.types.union)
    if (!unionNode?.members?.length) return undefined

    const deduped = dedupeMembers(unionNode.members)
    if (deduped.length === unionNode.members.length) return undefined

    return { ...unionNode, members: deduped }
  },
})
