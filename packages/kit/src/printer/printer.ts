import type { ImportNode, Printer, PrinterFactoryOptions, PrinterHandlerContext, PrinterPartial, SchemaNode } from '@kubb/ast'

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
  overrides?: PrinterPartial<T['output'], T['options']> | undefined
  /**
   * Optional root-level print override. When provided, becomes the public `printer.print`.
   * Use `this.transform(node)` inside this function to dispatch to the node-level handlers (`nodes`),
   * not the override itself, so recursion is safe. The root context is also the second argument.
   */
  print?:
    | ((
        this: PrinterHandlerContext<T['output'], T['options']>,
        node: SchemaNode,
        ctx: PrinterHandlerContext<T['output'], T['options']>,
      ) => T['printOutput'] | null)
    | undefined
}

function withOptions<TOptions extends object>(current: TOptions, extra?: Partial<TOptions>): TOptions {
  return extra ? { ...current, ...extra } : current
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
 * import { ast, definePrinter } from '@kubb/kit'
 *
 * type PrinterZod = ast.PrinterFactoryOptions<'zod', { strict?: boolean }, string>
 *
 * export const zodPrinter = definePrinter<PrinterZod>((options) => ({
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
export function definePrinter<T extends PrinterFactoryOptions = PrinterFactoryOptions>(build: PrinterBuilder<T>): (options?: T['options']) => Printer<T> {
  return (userOptions) => {
    const { name, options: resolvedOptions, nodes, overrides, print: printOverride } = build(userOptions ?? {})
    const merged = overrides ? { ...nodes, ...overrides } : nodes

    const collectedImports: Array<ImportNode> = []
    const importNode = (node: ImportNode): void => {
      collectedImports.push(node)
    }
    type Context = PrinterHandlerContext<T['output'], T['options']>

    const createDispatch = (table: PrinterPartial<T['output'], T['options']>) => {
      return (node: SchemaNode, options: T['options'], parent?: SchemaNode): T['output'] | null => {
        const handler = table[node.type]
        if (!handler) return null

        const context = createContext(options, node, parent)
        return (handler as (this: Context, node: SchemaNode, ctx: Context) => T['output'] | null).call(context, node, context)
      }
    }
    const dispatchMerged = createDispatch(merged)
    const dispatchBase = createDispatch(nodes)

    // `current` is the node whose handler gets this context, so it becomes the parent of what that handler transforms.
    function createContext(options: T['options'], current?: SchemaNode, parent?: SchemaNode): Context {
      const context: Context = {
        options,
        parent,
        import: importNode,
        transform: (node, extra) => dispatchMerged(node, withOptions(context.options, extra), current),
        base: (node, extra) => dispatchBase(node, withOptions(context.options, extra), parent),
      }
      return context
    }

    const drainImports = () => collectedImports.splice(0)

    const toPrinter = (options: T['options']): Printer<T> => {
      const root = createContext(options)
      return {
        name,
        options,
        transform: (node) => root.transform(node),
        print: printOverride ? (node: SchemaNode) => printOverride.call(root, node, root) : (node: SchemaNode) => root.transform(node),
        with: (extra) => toPrinter(withOptions(options, extra)),
        drainImports,
      }
    }

    return toPrinter(resolvedOptions)
  }
}
