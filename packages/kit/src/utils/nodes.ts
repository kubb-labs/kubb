import { ast } from '@kubb/ast'

/**
 * The `kind` of every AST node, to tell a node from a plain object.
 */
export const nodeKinds: ReadonlySet<unknown> = new Set(Object.values(ast.node.kinds))

/**
 * The fields of an AST node that hold data copied from the source document. What looks like a node in there is not one.
 */
export const literalFields: ReadonlySet<string> = new Set(['default', 'examples', 'extensions', 'links'])
