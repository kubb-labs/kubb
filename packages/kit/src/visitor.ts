import { memo, toError } from '@internals/utils'
import { ast, type FileNode, type Macro, type OperationNode, type SchemaNode, type SourceNode } from '@kubb/ast'
import { type NormalizedPlugin, type PluginVisitContext, type PluginVisitHooks, withContext } from '@kubb/core'
import { jsxRenderer } from '@kubb/renderer-jsx'
import { isKubbElement } from '@kubb/renderer-jsx/jsx-runtime'
import { getResolver } from './composables.ts'
import { resolveFile } from './file.ts'
import { resolveFrom } from './from.ts'
import { type RegisteredTemplate, slot, templatesOf, templateVariants } from './registry.ts'
import { DEFAULT_VARIANT, operationFilterTypes, resolveVariants } from './resolver/resolveOptions.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { TemplateContext, PrinterContext, PrinterFactory, TemplateKind, TemplateNode } from './types.ts'

const NO_NAMES: ReadonlySet<string> = new Set()

type Resolved<TNode> = { transformedNode: TNode; options: NormalizedPlugin['options'] }

type VariantRules = Pick<NormalizedPlugin['options'], 'exclude' | 'include' | 'override' | 'variants'>

type VisitState = {
  // The resolver is fixed for the whole walk, so reservations and templates agree on names.
  context: Omit<PrinterContext, 'options'> & { resolver: Resolver }
  macros: Array<Macro>
  // One list per kind, so the walk skips the work for a kind no template writes.
  templates: Record<TemplateKind, Array<RegisteredTemplate>>
  schemas: Map<SchemaNode, Resolved<SchemaNode> | Error>
  // Names the walk leaves out whatever the rules say.
  skipped: ReadonlySet<string>
  // Set by the first schema that throws. Later schemas are skipped.
  failed: boolean
  operations: Array<OperationNode>
  // Each operation after its macros and rules, shared by the schema pruning and the operation visit.
  resolvedOperations: Map<OperationNode, Resolved<OperationNode> | null | Error>
  printerFactory: PrinterFactory | undefined
  // Override merges are stable objects, so one printer per base options and per matching override.
  printers: WeakMap<object, unknown>
  // The plugin's own rules decide the variants of a node, also when an override sets other rules.
  rules: VariantRules
  hasVariantRules: boolean
  // Variants already reported as repeating declarations an earlier variant wrote.
  droppedVariants: Set<string>
}

// The driver hands visit hooks the normalized plugin, so its options are filled in.
function pluginOptions(ctx: PluginVisitContext): NormalizedPlugin['options'] {
  return (ctx.plugin as NormalizedPlugin).options
}

function getState(ctx: PluginVisitContext): VisitState | undefined {
  return ctx.memo.get(slot.visit(ctx.plugin.name)) as VisitState | undefined
}

function isEmpty(filters: ReadonlyArray<unknown> | undefined): boolean {
  return !filters?.length
}

// Applies the plugin's macros, then its include, exclude and override rules. Returns null for a node the rules leave out.
function resolveNode<TNode extends SchemaNode | OperationNode>(
  ctx: PluginVisitContext,
  resolver: Resolver,
  macros: Array<Macro>,
  node: TNode,
  skip?: { skipInclude?: boolean },
): Resolved<TNode> | null {
  const transformedNode = ast.macro.apply(node, macros)
  const options = pluginOptions(ctx)
  const { exclude, override } = options
  const include = skip?.skipInclude ? undefined : options.include
  if (isEmpty(exclude) && isEmpty(include) && isEmpty(override)) return { transformedNode, options }

  const resolved = resolver.default.options<NormalizedPlugin['options']>(transformedNode, { options, exclude, include, override })
  return resolved === null ? null : { transformedNode, options: resolved }
}

function hasSchemaName(filters: ReadonlyArray<{ type: string }> | undefined): boolean {
  return filters?.some(({ type }) => type === 'schemaName') ?? false
}

function resolveOperation({ ctx, state, node }: { ctx: PluginVisitContext; state: VisitState; node: OperationNode }): Resolved<OperationNode> | null {
  const cached = state.resolvedOperations.get(node)
  if (cached instanceof Error) throw cached
  if (cached !== undefined) return cached
  try {
    const resolved = resolveNode(ctx, state.context.resolver, state.macros, node)
    state.resolvedOperations.set(node, resolved)
    return resolved
  } catch (caughtError) {
    // Thrown again at this operation's own visit, so the error is reported at its turn.
    state.resolvedOperations.set(node, toError(caughtError))
    throw caughtError
  }
}

function keptOperations({ ctx, state }: { ctx: PluginVisitContext; state: VisitState }): Array<OperationNode> {
  return ctx.operations.flatMap((operation) => {
    try {
      const resolved = resolveOperation({ ctx, state, node: operation })
      return resolved ? [resolved.transformedNode] : []
    } catch {
      return []
    }
  })
}

// A schemaName exclude also drops the schemas only the excluded schemas reference.
function unusedSchemaNames(ctx: PluginVisitContext, resolver: Resolver, operations: Array<OperationNode>): Set<string> {
  const exclude = pluginOptions(ctx).exclude?.filter(({ type }) => type === 'schemaName') ?? []
  const excluded: Array<SchemaNode> = []
  const kept: Array<SchemaNode> = []
  for (const node of ctx.schemas) {
    const isExcluded = resolver.default.options(node, { options: pluginOptions(ctx), exclude }) === null
    const list = isExcluded ? excluded : kept
    list.push(node)
  }

  const unused = ast.graph.getUsedNames(excluded, kept)
  if (!unused.size) return unused
  const roots: Array<OperationNode | SchemaNode> = [...operations]
  for (const node of kept) {
    if (!node.name || !unused.has(node.name)) roots.push(node)
  }
  for (const name of ast.graph.getUsedNames(roots, kept)) unused.delete(name)
  return unused
}

// Names the walk leaves out: schemas only an excluded schema uses, and schemas an operation-based include does not use.
function skippedSchemaNames({ ctx, state }: { ctx: PluginVisitContext; state: VisitState }): ReadonlySet<string> {
  const { resolver } = state.context
  const { include, exclude } = pluginOptions(ctx)
  const byExclude = hasSchemaName(exclude)
  const byOperation = !hasSchemaName(include) && include?.some(({ type }) => operationFilterTypes.has(type))
  // Most configs set neither, and then no schema or operation is read here.
  if (!byExclude && !byOperation) return NO_NAMES

  const operations = keptOperations({ ctx, state })
  const skipped = byExclude ? unusedSchemaNames(ctx, resolver, operations) : new Set<string>()
  if (!byOperation) return skipped
  const used = ast.graph.getUsedNames(operations, ctx.schemas)
  for (const { name } of ctx.schemas) {
    if (name && !used.has(name)) skipped.add(name)
  }
  return skipped
}

// Keeps a schema the rules allow and reserves its name. Returns null when the rules leave it out.
function retainSchema(ctx: PluginVisitContext, state: VisitState, node: SchemaNode, skip?: { skipInclude?: boolean }): Resolved<SchemaNode> | null {
  if (state.failed) return null
  const { resolver } = state.context
  try {
    // Macros run for a skipped schema too, so every plugin sees the same macro calls.
    const resolved = resolveNode(ctx, resolver, state.macros, node, skip)
    const schemaName = resolved?.transformedNode.name
    if (!resolved || state.skipped.has(schemaName ?? '')) return null
    state.schemas.set(node, resolved)
    if (schemaName) resolver.reserveNames([resolver.name(schemaName)])
    return resolved
  } catch (caughtError) {
    // Reported at this node's turn, so the output of earlier schemas stays.
    state.schemas.set(node, toError(caughtError))
    state.failed = true
    return null
  }
}

// Calls `visit` for each reference of each schema, read after its macros ran. A schema added to `schemas` meanwhile is walked too.
function followReferences(schemas: Iterable<Resolved<SchemaNode>>, visit: (name: string, from: Resolved<SchemaNode>) => void): void {
  for (const from of schemas) {
    for (const name of ast.graph.getRefNames(from.transformedNode)) visit(name, from)
  }
}

// A schemaName include also keeps the schemas the matched schemas reference, so their imports resolve.
function keepReferenced(ctx: PluginVisitContext, state: VisitState, kept: Map<string, Resolved<SchemaNode>>): void {
  const inSpec = new Map<string, SchemaNode>()
  for (const node of ctx.schemas) {
    if (node.name) inSpec.set(node.name, node)
  }

  const rejected = new Set<string>()
  followReferences(kept.values(), (name) => {
    if (kept.has(name) || rejected.has(name)) return
    const node = inSpec.get(name)
    const resolved = node ? retainSchema(ctx, state, node, { skipInclude: true }) : null
    if (resolved) kept.set(name, resolved)
    else rejected.add(name)
  })
}

// A schemaName override also applies to the schemas the matched schemas reference, unless they match an override themselves.
function inheritOverrides(base: NormalizedPlugin['options'], kept: Map<string, Resolved<SchemaNode>>): void {
  const overridden: Array<Resolved<SchemaNode>> = []
  for (const resolved of kept.values()) {
    if (resolved.options !== base) overridden.push(resolved)
  }

  followReferences(overridden, (name, from) => {
    const target = kept.get(name)
    if (!target || target.options !== base) return
    target.options = from.options
    overridden.push(target)
  })
}

// Applies the schemaName rules that read schema references, once the walk kept its schemas.
function followSchemaNameRules(ctx: PluginVisitContext, state: VisitState): void {
  const options = pluginOptions(ctx)
  const keeps = hasSchemaName(options.include)
  const inherits = hasSchemaName(options.override)
  if (!keeps && !inherits) return

  const kept = new Map<string, Resolved<SchemaNode>>()
  for (const [node, resolved] of state.schemas) {
    if (node.name && !(resolved instanceof Error)) kept.set(node.name, resolved)
  }
  if (keeps) keepReferenced(ctx, state, kept)
  if (inherits) inheritOverrides(options, kept)
}

// Runs a template's `render` with `ctx` as `this`, as its context argument and as `useKubb()`.
function run<TArgs extends Array<unknown>, TResult>(ctx: object, fn: (...args: TArgs) => TResult, ...args: TArgs): TResult {
  return withContext(ctx, () => fn.apply(ctx, args))
}

function withPrinter(state: VisitState, ctx: PrinterContext, variant = DEFAULT_VARIANT): TemplateContext {
  const generatorContext: TemplateContext = {
    ...ctx,
    variant,
    printer: undefined,
    file: (node, options) => resolveFile(generatorContext, node, options),
    from: (source) => resolveFrom(generatorContext, source),
  }
  const { printerFactory, printers } = state
  if (!printerFactory) return generatorContext

  generatorContext.printer = memo(printers, ctx.options as object, () => withContext(ctx, printerFactory))
  return generatorContext
}

function hasVariantRules({ exclude, include, override }: VariantRules): boolean {
  return [exclude, include, override].some((filters) => filters?.some(({ type }) => type === 'variant'))
}

// The contexts one template renders a node with, one per variant the rules keep: `default`, the template's own, and the ones the plugin's `variants` option adds.
function variantContexts(state: VisitState, template: RegisteredTemplate, node: TemplateNode[TemplateKind], ctx: TemplateContext): Array<TemplateContext> {
  const { rules } = state
  // Most templates and configs name no variant, so the node renders once with the context it has.
  if (node.kind === ast.node.kinds.operations || (!template.variants && !rules.variants?.length && !state.hasVariantRules)) return [ctx]

  const options = ctx.options as NormalizedPlugin['options']
  const declared = templateVariants(template, node, options)
  return [...resolveVariants(node, [DEFAULT_VARIANT, ...declared], { ...rules, options })].map(([variant, resolved]) =>
    variant === DEFAULT_VARIANT && resolved === options ? ctx : withPrinter(state, { ...state.context, options: resolved }, variant),
  )
}

function isExported(source: SourceNode): boolean {
  return !!(source.export ?? source.isIndexable ?? source.isExportable)
}

function spaceOf(source: SourceNode): string {
  if (source.space) return source.space
  if (source.isTypeOnly != null) return source.isTypeOnly ? 'type' : 'value'
  return source.nodes?.[0]?.kind === 'Type' ? 'type' : 'value'
}

// The named declarations a render wrote, keyed the way the file manager keeps one per path, name, export and space. It never drops an unnamed source.
function declarationKeys(files: ReadonlyArray<FileNode>): Array<{ key: string; name: string }> {
  return files.flatMap((file) =>
    file.sources.flatMap((source) =>
      source.name ? [{ key: `${file.path}\0${source.name}\0${isExported(source)}\0${spaceOf(source)}`, name: source.name }] : [],
    ),
  )
}

// Records what `variant` wrote, and returns the names an earlier variant already wrote with the variant that wrote them first.
function repeatedDeclarations(variant: string, written: Map<string, string>, files: ReadonlyArray<FileNode>): { names: Array<string>; first?: string } {
  const names = new Set<string>()
  let first: string | undefined
  for (const { key, name } of declarationKeys(files)) {
    const owner = written.get(key) ?? variant
    written.set(key, owner)
    if (owner === variant) continue
    names.add(name)
    first ??= owner
  }
  return { names: [...names], first }
}

// Warns once per variant that repeats a declaration of an earlier variant: the file manager keeps the first, so the variant's copy is dropped.
function warnDroppedVariant(state: VisitState, ctx: TemplateContext, written: Map<string, string>, files: ReadonlyArray<FileNode>): void {
  const { names, first } = repeatedDeclarations(ctx.variant, written, files)
  if (!first || state.droppedVariants.has(ctx.variant)) return
  state.droppedVariants.add(ctx.variant)
  const list = names.map((name) => `"${name}"`).join(', ')
  ctx.warn(`Variant "${ctx.variant}" of "${ctx.plugin.name}" writes ${list} to the same file as variant "${first}", so its copy is dropped.`, {
    help: 'Give the variant options that move its output, such as `output.path`.',
  })
}

// Runs one template for one variant and stores what it returns. An unset `renderer` renders JSX elements with `jsxRenderer`. `null` keeps a template on files only.
async function renderVariant(
  template: RegisteredTemplate,
  node: TemplateNode[TemplateKind],
  ctx: TemplateContext,
  pointer?: string,
): Promise<ReadonlyArray<FileNode>> {
  const result = await run(ctx, template.render, node, ctx)
  const renderer = template.renderer !== undefined ? template.renderer : isKubbElement(result) ? jsxRenderer : null
  if (result && !Array.isArray(result) && (result as { kind?: unknown }).kind !== ast.node.kinds.file && !renderer) {
    ctx.warn(`"${template.name}" returned a value without a renderer to write it, so it wrote nothing.`, {
      help: 'Return a `FileNode` or `Array<FileNode>`, or return JSX and leave `renderer` unset.',
    })
  }
  return ctx.dispatch({ result, renderer, pointer })
}

// Renders each variant of one template, and warns for a variant that repeats what an earlier one wrote.
async function renderVariants(
  state: VisitState,
  template: RegisteredTemplate,
  node: TemplateNode[TemplateKind],
  contexts: Array<TemplateContext>,
  pointer?: string,
): Promise<void> {
  const written = new Map<string, string>()
  for (const variantContext of contexts) {
    const files = await renderVariant(template, node, variantContext, pointer)
    warnDroppedVariant(state, variantContext, written, files)
  }
}

async function render(state: VisitState, node: TemplateNode[TemplateKind], ctx: TemplateContext, pointer?: string): Promise<void> {
  for (const template of state.templates[node.kind]) {
    const contexts = variantContexts(state, template, node, ctx)
    const [only] = contexts
    // One context, as in every build without variants, has nothing to compare.
    if (contexts.length === 1 && only) await renderVariant(template, node, only, pointer)
    else await renderVariants(state, template, node, contexts, pointer)
  }
}

// Renders the templates of one kept schema or operation, and returns the context its `kubb:generate:*` hook gets.
async function renderNode(state: VisitState, { transformedNode, options }: Resolved<SchemaNode | OperationNode>): Promise<TemplateContext> {
  const generatorContext = withPrinter(state, { ...state.context, options })
  await render(state, transformedNode, generatorContext, transformedNode.pointer)
  return generatorContext
}

/**
 * Visit hooks that run a plugin's templates, macros and filters from memo. Kit's `defineExtension`
 * adds them to every plugin.
 */
export function generatorVisitor(): Required<PluginVisitHooks> {
  return {
    'kubb:plugin:visit:start'(ctx) {
      const { name } = ctx.plugin
      const resolver = getResolver(name, ctx.memo)
      resolver.setTags(ctx.meta.tags)
      const templates = templatesOf(ctx.memo, name)
      if (!templates.length) return
      const { exclude, include, override, variants } = pluginOptions(ctx)
      const rules: VariantRules = { exclude, include, override, variants }
      const ofKind = (kind: TemplateKind) => templates.filter((template) => template.kind === kind)

      const state: VisitState = {
        context: { ...ctx, resolver, getResolver: ((pluginName: string) => getResolver(pluginName, ctx.memo)) as VisitState['context']['getResolver'] },
        macros: (ctx.memo.get(slot.macros(name)) as Array<Macro> | undefined) ?? [],
        templates: { Schema: ofKind('Schema'), Operation: ofKind('Operation'), Operations: ofKind('Operations') },
        schemas: new Map(),
        skipped: NO_NAMES,
        failed: false,
        operations: [],
        resolvedOperations: new Map(),
        printerFactory: ctx.memo.get(slot.printer(name)) as VisitState['printerFactory'],
        printers: new WeakMap(),
        rules,
        hasVariantRules: hasVariantRules(rules),
        droppedVariants: new Set(),
      }
      ctx.memo.set(slot.visit(name), state)

      if (!state.templates.Schema.length) return

      // Reserve names before generation, with the same macros and filters, so later collisions get suffixes.
      state.skipped = skippedSchemaNames({ ctx, state })
      for (const node of ctx.schemas) retainSchema(ctx, state, node)

      followSchemaNameRules(ctx, state)
    },
    async 'kubb:plugin:visit:schema'(node, ctx) {
      const state = getState(ctx)
      const resolved = state?.schemas.get(node)
      if (resolved instanceof Error) throw resolved
      if (!state || !resolved) return

      const generatorContext = await renderNode(state, resolved)
      await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:schema', resolved.transformedNode, generatorContext))
    },
    async 'kubb:plugin:visit:operation'(node, ctx) {
      const state = getState(ctx)
      const pruned = state?.resolvedOperations.get(node)
      // A macro that failed while pruning schemas is reported here, even when no operation template runs.
      if (pruned instanceof Error) throw pruned
      if (!state || (!state.templates.Operation.length && !state.templates.Operations.length)) return
      const resolved = resolveOperation({ ctx, state, node })
      if (!resolved) return

      state.operations.push(resolved.transformedNode)
      if (!state.templates.Operation.length) return

      const generatorContext = await renderNode(state, resolved)
      await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:operation', resolved.transformedNode, generatorContext))
    },
    async 'kubb:plugin:visit:end'(ctx) {
      const state = getState(ctx)
      if (!state?.templates.Operations.length) return

      const generatorContext = withPrinter(state, { ...state.context, options: pluginOptions(ctx) })
      await render(state, ast.factory.createOperations({ operations: state.operations }), generatorContext)
      await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:operations', state.operations, generatorContext))
    },
  }
}
