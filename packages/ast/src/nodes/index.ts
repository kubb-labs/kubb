import type { ArrowFunctionNode, BreakNode, ConstNode, FunctionNode, JsxNode, TextNode, TypeNode } from './code.ts'
import type { ContentNode } from './content.ts'
import type { ExportNode, FileNode, ImportNode, SourceNode } from './file.ts'
import type { InputNode } from './input.ts'
import type { OperationNode, OperationsNode } from './operation.ts'
import type { ParameterNode } from './parameter.ts'
import type { PropertyNode } from './property.ts'
import type { RequestBodyNode } from './request-body.ts'
import type { ResponseNode } from './response.ts'
import type { SchemaNode } from './schema.ts'

export { createArrowFunction, createBreak, createConst, createFunction, createJsx, createText, createType } from './code.ts'
export { createContent } from './content.ts'
export { createFile } from '../file/create-file.ts'
export type { UserFileNode } from '../file/create-file.ts'
export { createExport, createImport, createSource } from './file.ts'
export type { ExportInput, ImportInput, ModuleName, Space } from './file.ts'
export { createInput } from './input.ts'
export { createOperation, createOperations } from './operation.ts'
export { createParameter } from './parameter.ts'
export { createProperty } from './property.ts'
export { createRequestBody } from './request-body.ts'
export { createResponse } from './response.ts'
export { createSchema } from './schema.ts'

/**
 * Union of all AST node types.
 *
 * This lets TypeScript narrow types in `switch (node.kind)` blocks.
 *
 * @example
 * ```ts
 * function getKind(node: Node): string {
 *   switch (node.kind) {
 *     case nodeKinds.input:
 *       return 'input'
 *     default:
 *       return 'other'
 *   }
 * }
 * ```
 */
export type Node =
  | InputNode
  | OperationNode
  | OperationsNode
  | SchemaNode
  | PropertyNode
  | ParameterNode
  | ResponseNode
  | RequestBodyNode
  | ContentNode
  | FileNode
  | ImportNode
  | ExportNode
  | SourceNode
  | ConstNode
  | TypeNode
  | FunctionNode
  | ArrowFunctionNode
  | TextNode
  | BreakNode
  | JsxNode
