import type { ImportNode } from '../nodes/file.ts'
import type { SchemaNode, SchemaNodeByType, SchemaType } from '../nodes/schema.ts'

/**
 * Runtime context passed to printer handlers, both as `this` and as the second argument.
 *
 * `this.transform` dispatches to node-level handlers from `nodes`.
 *
 * @example
 * ```ts
 * const context: PrinterHandlerContext<string, {}> = {
 *   options: {},
 *   transform: () => 'value',
 *   base: () => 'value',
 * }
 * ```
 */
export type PrinterHandlerContext<TOutput, TOptions extends object> = {
  /**
   * Recursively transform a nested `SchemaNode` to `TOutput` using the node-level handlers.
   * Use `this.transform` inside `nodes` handlers and inside the `print` override.
   * The optional `options` are merged over `this.options` for that child call only.
   */
  transform: (node: SchemaNode, options?: Partial<TOptions>) => TOutput | null
  /**
   * Run the printer's built-in handler for the node, ignoring any override for its type.
   * Inside an override, `this.base(node)` returns what the printer would have emitted,
   * so the override can wrap it instead of re-implementing the handler. Nested nodes
   * still dispatch through the overrides. The optional `options` merge like `this.transform`.
   */
  base: (node: SchemaNode, options?: Partial<TOptions>) => TOutput | null
  /** Declares an import the printed code needs. The generator reads it back with `printer.drainImports()`. */
  import: (node: ImportNode) => void
  /**
   * Options for this printer instance.
   */
  options: TOptions
  /** The schema node whose handler called `this.transform`, `undefined` at the root. */
  parent?: SchemaNode | undefined
}

/**
 * Handler for one schema node type. The handler context is `this` and the second argument,
 * so an arrow function can read it as `ctx`. The second argument is typed as optional, so an
 * arrow function asserts it with `ctx!`.
 *
 * @example
 * ```ts
 * const handler: PrinterHandler<string, {}, 'array'> = (node, ctx) => `Array<${ctx!.transform(node.items[0]!)}>`
 * ```
 */
export type PrinterHandler<TOutput, TOptions extends object, T extends SchemaType = SchemaType> = (
  this: PrinterHandlerContext<TOutput, TOptions>,
  node: SchemaNodeByType[T],
  // Optional and without the options type, so one-argument handler types stay assignable and
  // a union of printer tables keeps its contextual `this`. Use `this.options` for typed options.
  ctx?: PrinterHandlerContext<TOutput, object>,
) => TOutput | null

/**
 * Partial map of per-node-type handler overrides for a printer.
 *
 * Each key is a `SchemaType` string (e.g. `'date'`, `'string'`).
 * Supply only the handlers you want to replace. The printer's built-in
 * defaults fill in the rest.
 *
 * @example
 * ```ts
 * pluginZod({
 *   printer: {
 *     nodes: {
 *       date(): string {
 *         return 'z.string().date()'
 *       },
 *     } satisfies PrinterPartial<string, PrinterZodOptions>,
 *   },
 * })
 * ```
 */
export type PrinterPartial<TOutput, TOptions extends object> = Partial<{
  [K in SchemaType]: PrinterHandler<TOutput, TOptions, K>
}>

/**
 * Generic shape used by `definePrinter`.
 *
 * - `TName` unique string identifier (e.g. `'zod'`, `'ts'`)
 * - `TOptions` options passed to and stored on the printer instance
 * - `TOutput` the type emitted by node handlers
 * - `TPrintOutput` type returned by public `print` (defaults to `TOutput`)
 *
 * @example
 * ```ts
 * type MyPrinter = PrinterFactoryOptions<'my', { strict: boolean }, string>
 * ```
 */
export type PrinterFactoryOptions<TName extends string = string, TOptions extends object = object, TOutput = unknown, TPrintOutput = TOutput> = {
  name: TName
  options: TOptions
  output: TOutput
  printOutput: TPrintOutput
}

/**
 * Printer instance returned by a printer factory.
 *
 * @example
 * ```ts
 * const printer = definePrinter((options: {}) => ({ name: 'x', options, nodes: {} }))({})
 * ```
 */
export type Printer<T extends PrinterFactoryOptions = PrinterFactoryOptions> = {
  /**
   * Unique identifier supplied at creation time.
   */
  name: T['name']
  /**
   * Options for this printer instance.
   */
  options: T['options']
  /**
   * Node-level dispatcher, converts a `SchemaNode` directly to `TOutput` using the `nodes` handlers.
   * Always dispatches through the `nodes` map. Never calls the `print` override.
   * Reach for it when you need the raw output (e.g. `ts.TypeNode`) without declaration wrapping.
   */
  transform: (node: SchemaNode) => T['output'] | null
  /**
   * Public printer. If the builder provides a root-level `print`, this calls that
   * higher-level function (which may produce full declarations).
   * Otherwise, falls back to the node-level dispatcher.
   */
  print: (node: SchemaNode) => T['printOutput'] | null
  /** Returns this printer with `extra` merged over its options, sharing its handlers and imports, such as `printer.with({ keysToOmit: ['id'] })`. */
  with: (extra: Partial<T['options']>) => Printer<T>
  /** Returns the imports declared with `this.import(...)` since the last call, then clears them. */
  drainImports: () => Array<ImportNode>
}
