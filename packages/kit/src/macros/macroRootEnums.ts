import { escapePointerToken } from '@internals/utils'
import { ast } from '@kubb/ast'
import type { InputNode, SchemaNode } from '@kubb/ast'
import { defineMacro } from '../authoring.ts'

/**
 * Collects the named inline enums, keyed by name. A name that a top-level schema already has is left out, and a name that
 * recurs keeps the first enum, so each name gets one shared type.
 */
function collectInlineEnums(input: InputNode): Map<string, SchemaNode> {
  const topLevelNames = new Set(input.schemas.map((schema) => schema.name))
  const enums = new Map<string, SchemaNode>()
  for (const node of ast.node.collect<SchemaNode>(input, { schema: (schema) => schema })) {
    if (node.type !== 'enum' || !node.name || topLevelNames.has(node.name) || enums.has(node.name)) continue
    enums.set(node.name, { ...node, optional: undefined, nullish: undefined })
  }

  return enums
}

/**
 * Moves each named inline enum to the top level and puts a ref in its place, which keeps the fields of that place, such as
 * `optional` and `description`. It needs the whole tree, so set it on the adapter, not on a plugin.
 *
 * @example
 * ```ts
 * const next = ast.macro.apply(input, [macroRootEnums])
 * ```
 */
export const macroRootEnums = defineMacro({
  name: 'root-enums',
  input(input) {
    const enums = collectInlineEnums(input)
    if (enums.size === 0) return undefined

    const node = ast.node.transform(input, {
      schema(schema) {
        if (schema.type !== 'enum' || !schema.name || !enums.has(schema.name)) return undefined

        return ast.factory.createSchema({
          type: 'ref',
          name: schema.name,
          ref: `#/components/schemas/${escapePointerToken(schema.name)}`,
          optional: schema.optional,
          nullish: schema.nullish,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly,
          deprecated: schema.deprecated,
          description: schema.description,
          default: schema.default,
          examples: schema.examples,
        })
      },
    })

    return { ...node, schemas: [...enums.values(), ...node.schemas] }
  },
})
