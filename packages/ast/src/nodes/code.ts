import { nodeKinds } from './node-kinds.ts'
import { type BaseNode, nodeFactory } from './base.ts'

/**
 * JSDoc documentation metadata attached to code declarations.
 */
export type JSDocNode = {
  /**
   * JSDoc comment lines. `undefined` entries are filtered out during rendering.
   *
   * @example
   * ```ts
   * ['@description A pet resource', '@deprecated']
   * ```
   */
  comments?: Array<string | undefined> | undefined
}

/**
 * AST node representing a TypeScript `const` declaration.
 *
 * Mirrors the props of the `Const` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createConst({ name: 'pet', export: true, asConst: true })
 * // export const pet = ... as const
 * ```
 */
export type ConstNode = BaseNode & {
  kind: 'Const'
  /**
   * Name of the constant declaration.
   */
  name: string
  /**
   * Whether the declaration should be exported.
   */
  export?: boolean | null | undefined
  /**
   * Explicit type annotation.
   *
   * @example Type reference
   * `'Pet'`
   */
  type?: string | null | undefined
  /**
   * JSDoc documentation metadata.
   */
  JSDoc?: JSDocNode | null | undefined
  /**
   * Whether to append `as const` to the declaration.
   */
  asConst?: boolean | null | undefined
  /**
   * Child nodes representing the value of the constant (children of the `Const` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode> | undefined
}

/**
 * AST node representing a TypeScript `type` alias declaration.
 *
 * Mirrors the props of the `Type` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createType({ name: 'Pet', export: true })
 * // export type Pet = ...
 * ```
 */
export type TypeNode = BaseNode & {
  kind: 'Type'
  /**
   * Name of the type alias.
   */
  name: string
  /**
   * Whether the declaration should be exported.
   */
  export?: boolean | null | undefined
  /**
   * How the declaration is written.
   * - `'type'` declares `type Name = …`
   * - `'interface'` declares `interface Name { … }`, so the body must be an object type
   *
   * @default 'type'
   */
  syntax?: 'type' | 'interface' | null | undefined
  /**
   * JSDoc documentation metadata.
   */
  JSDoc?: JSDocNode | null | undefined
  /**
   * Child nodes representing the type body (children of the `Type` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode> | undefined
}

/**
 * AST node representing a TypeScript `function` declaration.
 *
 * Mirrors the props of the `Function` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createFunction({ name: 'getPet', export: true, async: true, returnType: 'Pet' })
 * // export async function getPet(): Promise<Pet> { ... }
 * ```
 */
export type FunctionNode = BaseNode & {
  kind: 'Function'
  /**
   * Name of the function.
   */
  name: string
  /**
   * Whether the function is a default export.
   */
  default?: boolean | null | undefined
  /**
   * Function parameter list as a pre-rendered string, written verbatim between the parentheses.
   *
   * @example
   * `'id: string, config: Config = {}'`
   */
  params?: string | null | undefined
  /**
   * Whether the function should be exported.
   */
  export?: boolean | null | undefined
  /**
   * Whether the function is async. When `true`, the return type is wrapped in `Promise<>`.
   */
  async?: boolean | null | undefined
  /**
   * TypeScript generic type parameters.
   *
   * @example Constrained generics
   * `['T', 'U extends string']`
   */
  generics?: string | Array<string> | null | undefined
  /**
   * Return type annotation.
   *
   * @example Type reference
   * `'Pet'`
   */
  returnType?: string | null | undefined
  /**
   * JSDoc documentation metadata.
   */
  JSDoc?: JSDocNode | null | undefined
  /**
   * Child nodes representing the function body (children of the `Function` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode> | undefined
}

/**
 * AST node representing a TypeScript arrow function (`const name = () => { ... }`).
 *
 * Mirrors the props of the `Function.Arrow` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createArrowFunction({ name: 'getPet', export: true, singleLine: true })
 * // export const getPet = () => ...
 * ```
 */
export type ArrowFunctionNode = Omit<FunctionNode, 'kind'> & {
  kind: 'ArrowFunction'
  /**
   * Render the arrow function body as a single-line expression.
   */
  singleLine?: boolean | null | undefined
}

/**
 * AST node representing a raw text/string fragment in the source output.
 *
 * Used instead of bare `string` values so that all entries in `nodes` arrays
 * are typed `CodeNode` objects rather than a mixed `CodeNode | string` union.
 *
 * @example
 * ```ts
 * createText('return fetch(id)')
 * // { kind: 'Text', value: 'return fetch(id)' }
 * ```
 */
export type TextNode = BaseNode & {
  kind: 'Text'
  /**
   * The raw string content.
   */
  value: string
}

/**
 * AST node representing a blank line in the source output.
 *
 * Corresponds to `<br/>` in JSX components. `printNodes` turns a `Break` between two
 * statements into one blank line. Consecutive breaks, and breaks at the start or end of
 * the list, are folded away, so a `Break` never produces more than one blank line.
 *
 * @example
 * ```ts
 * createBreak()
 * // { kind: 'Break' }
 * ```
 */
export type BreakNode = BaseNode & {
  kind: 'Break'
}

/**
 * AST node representing a raw JSX fragment in the source output.
 *
 * Mirrors the `Jsx` component from `@kubb/renderer-jsx`. Embeds raw JSX/TSX markup
 * (including fragments `<>…</>`) directly in generated code.
 *
 * @example
 * ```ts
 * createJsx('<>\n  <a href={href}>Open</a>\n</>')
 * // { kind: 'Jsx', value: '<>\n  <a href={href}>Open</a>\n</>' }
 * ```
 */
export type JsxNode = BaseNode & {
  kind: 'Jsx'
  /**
   * The raw JSX string content.
   */
  value: string
}

/**
 * Union of all code-generation AST nodes.
 *
 * These nodes mirror the JSX components from `@kubb/renderer-jsx` and are used as
 * structured children in {@link SourceNode.nodes}.
 */
export type CodeNode = ConstNode | TypeNode | FunctionNode | ArrowFunctionNode | TextNode | BreakNode | JsxNode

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
