import { nodeKinds } from '../constants.ts'
import { nodeFactory } from './base.ts'
import type { ArrowFunctionNode, BreakNode, ConstNode, FunctionNode, JsxNode, TextNode, TypeNode } from './generated.ts'

export type { ArrowFunctionNode, BreakNode, CodeNode, ConstNode, FunctionNode, FunctionNodeBase, JSDocNode, JsxNode, TextNode, TypeNode } from './generated.ts'

/**
 * Creates a `ConstNode` representing a TypeScript `const` declaration.
 *
 * @example Exported constant with type and `as const`
 * ```ts
 * createConst({ name: 'pets', export: true, type: 'Pet[]', asConst: true })
 * // export const pets: Pet[] = ... as const
 * ```
 */
export const createConst = nodeFactory<ConstNode>(nodeKinds.const)

/**
 * Creates a `TypeNode` representing a TypeScript `type` alias declaration.
 *
 * @example
 * ```ts
 * createType({ name: 'Pet', export: true })
 * // export type Pet = ...
 * ```
 */
export const createType = nodeFactory<TypeNode>(nodeKinds.type)

/**
 * Creates a `FunctionNode` representing a TypeScript `function` declaration.
 *
 * @example
 * ```ts
 * createFunction({ name: 'fetchPet', export: true, async: true, returnType: 'Pet' })
 * // export async function fetchPet(): Promise<Pet> { ... }
 * ```
 */
export const createFunction = nodeFactory<FunctionNode>(nodeKinds.function)

/**
 * Creates an `ArrowFunctionNode` representing a TypeScript arrow function.
 *
 * @example
 * ```ts
 * createArrowFunction({ name: 'double', export: true, params: 'n: number', singleLine: true })
 * // export const double = (n: number) => ...
 * ```
 */
export const createArrowFunction = nodeFactory<ArrowFunctionNode>(nodeKinds.arrowFunction)

/**
 * Creates a {@link TextNode} representing a raw string fragment in the source output.
 *
 * @example
 * ```ts
 * createText('return fetch(id)')
 * // { kind: 'Text', value: 'return fetch(id)' }
 * ```
 */
export function createText(value: string): TextNode {
  return { kind: nodeKinds.text, value }
}

/**
 * Creates a {@link BreakNode} representing a line break in the source output.
 *
 * @example
 * ```ts
 * createBreak()
 * // { kind: 'Break' }
 * ```
 */
export function createBreak(): BreakNode {
  return { kind: nodeKinds.break }
}

/**
 * Creates a {@link JsxNode} representing a raw JSX fragment in the source output.
 *
 * @example
 * ```ts
 * createJsx('<>\n  <a href={href}>Open</a>\n</>')
 * // { kind: 'Jsx', value: '<>\n  <a href={href}>Open</a>\n</>' }
 * ```
 */
export function createJsx(value: string): JsxNode {
  return { kind: nodeKinds.jsx, value }
}
