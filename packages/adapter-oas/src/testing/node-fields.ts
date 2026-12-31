import { isRecord } from '@internals/utils'
import { ast } from '@kubb/kit'

const kinds: ReadonlySet<unknown> = new Set(Object.values(ast.node.kinds))

/**
 * Tells an AST node from a plain object.
 */
export function isNode(value: unknown): value is ast.Node {
  return isRecord(value) && kinds.has(value.kind)
}

/**
 * The fields that hold data copied from the spec, in which nothing is a node.
 */
export const dataFields: ReadonlySet<string> = new Set(['default', 'examples', 'extensions', 'links'])
