import type { ImportNode } from './nodes/file.ts'
import type { SchemaNode, SchemaNodeByType, SchemaType } from './nodes/schema.ts'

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
  parent?: SchemaNode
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

/**
 * Builder function passed to `definePrinter`.
 *
 * It receives resolved options and returns:
 * - `name`
 * - `options`
 * - `nodes` handlers
 * - optional top-level `print` override
 *
 * @example
 * ```ts
 * const build = (options: {}) => ({ name: 'x' as const, options, nodes: {} })
 * ```
 */
export type PrinterBuilder<T extends PrinterFactoryOptions> = (options: T['options']) => {
  name: T['name']
  /**
   * Options to store on the printer.
   */
  options: T['options']
  nodes: PrinterPartial<T['output'], T['options']>
  /**
   * User-supplied handler overrides. An override wins over the matching `nodes` handler,
   * and can call `this.base(node)` to reuse the handler it replaced. Pass overrides here
   * instead of spreading them into `nodes`, otherwise `this.base` cannot find the original.
   */
  overrides?: PrinterPartial<T['output'], T['options']>
  /**
   * Optional root-level print override. When provided, becomes the public `printer.print`.
   * Use `this.transform(node)` inside this function to dispatch to the node-level handlers (`nodes`),
   * not the override itself, so recursion is safe. The root context is also the second argument.
   */
  print?: (
    this: PrinterHandlerContext<T['output'], T['options']>,
    node: SchemaNode,
    ctx: PrinterHandlerContext<T['output'], T['options']>,
  ) => T['printOutput'] | null
}
/**
 * Creates a schema printer: a function that takes a `SchemaNode` and emits
 * code in your target language. Each plugin that produces code from schemas
 * (TypeScript types, Zod schemas, Faker factories) ships a printer built
 * with this helper.
 *
 * The builder receives resolved options and returns:
 *
 * - `name` unique identifier for the printer.
 * - `options` stored on the returned printer instance.
 * - `nodes` map of `SchemaType` → handler. Handlers return the rendered
 *   output (a string, a TypeScript AST node, ...) for that schema type.
 * - `overrides` (optional), user-supplied handlers that win over `nodes`.
 *   An override can call `this.base(node)` to reuse the handler it replaced.
 * - `print` (optional), top-level override exposed as `printer.print`.
 *   Use `this.transform(node)` inside it to dispatch to `nodes` recursively.
 *
 * Without a `print` override, `printer.print` falls back to `printer.transform`
 * (the node-level dispatcher).
 *
 * @example Tiny Zod printer
 * ```ts
 * import { ast, createPrinter } from '@kubb/kit'
 *
 * type PrinterZod = ast.PrinterFactoryOptions<'zod', { strict?: boolean }, string>
 *
 * export const zodPrinter = createPrinter<PrinterZod>((options) => ({
 *   name: 'zod',
 *   options: { strict: options.strict ?? true },
 *   nodes: {
 *     string: () => 'z.string()',
 *     object(node) {
 *       const props = node.properties
 *         .map((p) => `${p.name}: ${this.transform(p.schema)}`)
 *         .join(', ')
 *       return `z.object({ ${props} })`
 *     },
 *   },
 * }))
 * ```
 */
export function createPrinter<T extends PrinterFactoryOptions = PrinterFactoryOptions>(build: PrinterBuilder<T>): (options?: T['options']) => Printer<T> {
  return (options) => {
    const { name, options: resolvedOptions, nodes, overrides, print } = build((options ?? {}) as T['options'])
    const handlers = new PrinterHandlers<T>({ name, nodes, overrides, print })
    return new SchemaPrinter(handlers, resolvedOptions)
  }
}

type Handler<T extends PrinterFactoryOptions> = (this: PrinterContext<T>, node: SchemaNode, ctx: PrinterContext<T>) => T['output'] | null

function withOptions<TOptions extends object>(current: TOptions, extra?: Partial<TOptions>): TOptions {
  return extra ? { ...current, ...extra } : current
}

/**
 * The handler tables and the import list one printer and every `printer.with()` copy of it share.
 */
class PrinterHandlers<T extends PrinterFactoryOptions> {
  readonly name: T['name']
  readonly #nodes: PrinterPartial<T['output'], T['options']>
  readonly #merged: PrinterPartial<T['output'], T['options']>
  readonly #print: ReturnType<PrinterBuilder<T>>['print']
  readonly #imports: Array<ImportNode> = []

  constructor({ name, nodes, overrides, print }: Pick<ReturnType<PrinterBuilder<T>>, 'name' | 'nodes' | 'overrides' | 'print'>) {
    this.name = name
    this.#nodes = nodes
    this.#merged = overrides ? { ...nodes, ...overrides } : nodes
    this.#print = print
  }

  /** Runs the handler for `node.type` from the merged table, or from the built-in `nodes` when `base` is set. */
  dispatch({ node, options, parent, base = false }: { node: SchemaNode; options: T['options']; parent?: SchemaNode; base?: boolean }): T['output'] | null {
    const handler = (base ? this.#nodes : this.#merged)[node.type] as Handler<T> | undefined
    if (!handler) return null

    const context = new PrinterContext(this, { options, current: node, parent })
    return handler.call(context, node, context)
  }

  print(node: SchemaNode, root: PrinterContext<T>): T['printOutput'] | null {
    return this.#print ? this.#print.call(root, node, root) : root.transform(node)
  }

  addImport(node: ImportNode): void {
    this.#imports.push(node)
  }

  drainImports(): Array<ImportNode> {
    return this.#imports.splice(0)
  }
}

/**
 * The context a handler receives as its second argument and as `this`. Its members are arrow
 * functions, so a handler can destructure them (`const { transform } = ctx`).
 */
class PrinterContext<T extends PrinterFactoryOptions> implements PrinterHandlerContext<T['output'], T['options']> {
  options: T['options']
  readonly parent: SchemaNode | undefined
  readonly #handlers: PrinterHandlers<T>
  // The node whose handler gets this context, so it becomes the parent of what that handler transforms.
  readonly #current: SchemaNode | undefined

  constructor(handlers: PrinterHandlers<T>, { options, current, parent }: { options: T['options']; current?: SchemaNode; parent?: SchemaNode }) {
    this.#handlers = handlers
    this.options = options
    this.#current = current
    this.parent = parent
  }

  transform = (node: SchemaNode, extra?: Partial<T['options']>): T['output'] | null =>
    this.#handlers.dispatch({ node, options: withOptions(this.options, extra), parent: this.#current })

  base = (node: SchemaNode, extra?: Partial<T['options']>): T['output'] | null =>
    this.#handlers.dispatch({ node, options: withOptions(this.options, extra), parent: this.parent, base: true })

  import = (node: ImportNode): void => {
    this.#handlers.addImport(node)
  }
}

/**
 * The printer `createPrinter` returns. Its members are arrow functions, so `nodes.map(printer.print)` works.
 */
class SchemaPrinter<T extends PrinterFactoryOptions> implements Printer<T> {
  readonly name: T['name']
  readonly options: T['options']
  readonly #handlers: PrinterHandlers<T>
  readonly #root: PrinterContext<T>

  constructor(handlers: PrinterHandlers<T>, options: T['options']) {
    this.#handlers = handlers
    this.name = handlers.name
    this.options = options
    this.#root = new PrinterContext(handlers, { options })
  }

  transform = (node: SchemaNode): T['output'] | null => this.#root.transform(node)

  print = (node: SchemaNode): T['printOutput'] | null => this.#handlers.print(node, this.#root)

  with = (extra: Partial<T['options']>): Printer<T> => new SchemaPrinter(this.#handlers, withOptions(this.options, extra))

  drainImports = (): Array<ImportNode> => this.#handlers.drainImports()
}
