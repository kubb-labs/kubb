import { nodeKinds } from '../node-kinds.ts'
import { nodeFactory } from './base.ts'
import type { ExportNode, ImportNode } from './file.ts'

/**
 * Creates an `ImportNode`.
 *
 * @example
 * `createImport({ names: [{ name: 'useState' }], path: 'react' })`
 */
export const createImport = nodeFactory<ImportNode>(nodeKinds.import)

/**
 * Creates an `ExportNode`.
 *
 * @example
 * `createExport({ names: [{ name: '*' }], path: './utils' })`
 */
export const createExport = nodeFactory<ExportNode>(nodeKinds.export)
