import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'

const kinds: ReadonlySet<unknown> = new Set(Object.values(ast.node.kinds))

/**
 * Tells an AST node from a plain object.
 */
export function isNode(value: unknown): value is ast.Node {
  return isRecord(value) && kinds.has(value.kind)
}

/**
 * The fields of an AST node that hold data copied from the source document. What looks like a node in there is not one.
 */
export const dataFields: ReadonlySet<string> = new Set(['default', 'examples', 'extensions', 'links'])
