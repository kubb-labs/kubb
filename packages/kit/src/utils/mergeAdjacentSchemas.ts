import { ast } from '@kubb/ast'
import type { SchemaNode } from '@kubb/ast'

function mergeObjects(left: ast.SchemaNodeByType['object'], right: ast.SchemaNodeByType['object']): SchemaNode {
  return ast.factory.createSchema({
    ...left,
    properties: [...(left.properties ?? []), ...(right.properties ?? [])],
    ...((left.extensions || right.extensions) && { extensions: { ...left.extensions, ...right.extensions } }),
    ...((left.conditionals || right.conditionals) && { conditionals: [...(left.conditionals ?? []), ...(right.conditionals ?? [])] }),
  })
}

// `mergeObjects` cannot move these keywords onto the object before it.
function hasOwnConstraints(node: ast.SchemaNodeByType['object']): boolean {
  return (
    node.additionalProperties !== undefined ||
    !!node.patternProperties ||
    !!node.propertyNames ||
    node.min !== undefined ||
    node.max !== undefined ||
    !!node.nullable
  )
}

/**
 * Merges a run of adjacent anonymous object members into one. Named or non-object members break the
 * run and pass through unchanged. The merge follows member order, so callers control which members
 * combine by where they place them in the sequence.
 *
 * The merged object keeps the properties, extensions and `conditionals` (`if`/`then`/`else`,
 * `dependentRequired` and `dependentSchemas`) of every member. A member with `additionalProperties`,
 * `patternProperties`, `propertyNames`, a property count limit or `nullable` starts a new run.
 *
 * @example
 * ```ts
 * const merged = [...mergeAdjacentObjectsLazy([objectA, objectB])]
 * ```
 */
export function* mergeAdjacentObjectsLazy(members: Iterable<SchemaNode>): Generator<SchemaNode, void, undefined> {
  let acc: SchemaNode | undefined

  for (const member of members) {
    const objectMember = ast.schema.narrow(member, 'object')
    if (objectMember && !objectMember.name && !hasOwnConstraints(objectMember) && acc !== undefined) {
      const accObject = ast.schema.narrow(acc, 'object')
      if (accObject && !accObject.name) {
        acc = mergeObjects(accObject, objectMember)
        continue
      }
    }
    if (acc !== undefined) yield acc
    acc = member
  }

  if (acc !== undefined) yield acc
}
