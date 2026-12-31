import { nodeKinds } from './node-kinds.ts'
import { type NodeFactory, nodeFactory } from './base.ts'
import type { ExportNode, ImportNode } from './file.ts'

/**
 * Creates an `ImportNode`.
 *
 * @example
 * `createImport({ names: [{ name: 'useState' }], path: 'react' })`
 */
export const createImport: NodeFactory<ImportNode> = nodeFactory(nodeKinds.import)

/**
 * Creates an `ExportNode`.
 *
 * @example
 * `createExport({ names: [{ name: '*' }], path: './utils' })`
 */
export const createExport: NodeFactory<ExportNode> = nodeFactory(nodeKinds.export)
