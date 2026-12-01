import { memo, toError } from '@internals/utils'
import { ast, type Macro, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type NormalizedPlugin, type PluginVisitContext, type PluginVisitHooks, withContext } from '@kubb/core'
import { jsxRenderer } from '@kubb/renderer-jsx'
import { isKubbElement } from '@kubb/renderer-jsx/jsx-runtime'
import { getResolver, type RegisteredTemplate, slot } from './composables.ts'
import { resolveFile } from './file.ts'
import { resolveFrom, schemasByName } from './from.ts'
import { createPeer, type Peer } from './peer.ts'
import { operationFilterTypes } from './resolver/resolveOptions.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { TemplateContext, PrinterContext, PrinterFactory, TemplateKind, TemplateNode } from './types.ts'

const NO_NAMES: ReadonlySet<string> = new Set()

type Resolved<TNode> = { transformedNode: TNode; options: NormalizedPlugin['options'] }

type VisitState = {
  // The resolver is fixed for the whole walk, so reservations and templates agree on names.
  context: Omit<PrinterContext, 'options'> & { resolver: Resolver }
  macros: Array<Macro>
  // One list per kind, so the walk skips the work for a kind no template writes.
  templates: Record<TemplateKind, Array<RegisteredTemplate>>
  schemas: Map<SchemaNode, Resolved<SchemaNode> | Error>
  // Names the walk leaves out whatever the rules say.
  skipped: ReadonlySet<string>
  // What other plugins read through `from()`, with the nodes they ask this plugin to render after the walk.
  peer: Peer
  // Set by the first schema that throws. Later schemas are skipped.
  failed: boolean
  operations: Array<OperationNode>
  // Each operation after its macros and rules, shared by the schema pruning and the operation visit.
  resolvedOperations: Map<OperationNode, Resolved<OperationNode> | null | Error>
  printerFactory: PrinterFactory | undefined
  // Override merges are stable objects, so one printer per base options and per matching override.
  printers: WeakMap<object, unknown>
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

// The plugin's options for `node` after its include, exclude and override rules. Returns null for a node the rules leave out.
function resolveRules(
  ctx: PluginVisitContext,
  resolver: Resolver,
  node: SchemaNode | OperationNode,
  skip?: { skipInclude?: boolean },
): NormalizedPlugin['options'] | null {
  const options = pluginOptions(ctx)
  const { exclude, override } = options
  const include = skip?.skipInclude ? undefined : options.include
  if (isEmpty(exclude) && isEmpty(include) && isEmpty(override)) return options

  return resolver.default.options<NormalizedPlugin['options']>(node, { options, exclude, include, override })
}

// Applies the plugin's macros, then its rules. Returns null for a node the rules leave out.
function resolveNode<TNode extends SchemaNode | OperationNode>(
  ctx: PluginVisitContext,
  resolver: Resolver,
  macros: Array<Macro>,
  node: TNode,
  skip?: { skipInclude?: boolean },
): Resolved<TNode> | null {
  const transformedNode = ast.macro.apply(node, macros)
  const options = resolveRules(ctx, resolver, transformedNode, skip)
  return options === null ? null : { transformedNode, options }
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
    // The filter list is also the cache key, so these results stay apart from the plugin's own.
    const isExcluded = resolver.default.options(node, { options: exclude, exclude }) === null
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

// Names the walk leaves out: schemas only an excluded schema uses, kept apart as `excluded`, and schemas an operation-based include does not use.
function skippedSchemaNames({ ctx, state }: { ctx: PluginVisitContext; state: VisitState }): { skipped: ReadonlySet<string>; excluded: ReadonlySet<string> } {
  const { resolver } = state.context
  const { include, exclude } = pluginOptions(ctx)
  const byExclude = hasSchemaName(exclude)
  const byOperation = !hasSchemaName(include) && include?.some(({ type }) => operationFilterTypes.has(type))
  // Most configs set neither, and then no schema or operation is read here.
  if (!byExclude && !byOperation) return { skipped: NO_NAMES, excluded: NO_NAMES }

  const operations = keptOperations({ ctx, state })
  const excluded = byExclude ? unusedSchemaNames(ctx, resolver, operations) : NO_NAMES
  if (!byOperation) return { skipped: excluded, excluded }
  const skipped = new Set(excluded)
  const used = ast.graph.getUsedNames(operations, ctx.schemas)
  for (const { name } of ctx.schemas) {
    if (name && !used.has(name)) skipped.add(name)
  }
  return { skipped, excluded }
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

function withPrinter(state: VisitState, ctx: PrinterContext): TemplateContext {
  const generatorContext: TemplateContext = {
    ...ctx,
    printer: undefined,
    file: (node, options) => resolveFile(generatorContext, node, options),
    from: (source) => resolveFrom(generatorContext, source),
  }
  const { printerFactory, printers } = state
  if (!printerFactory) return generatorContext

  generatorContext.printer = memo(printers, ctx.options as object, () => withContext(ctx, printerFactory))
  return generatorContext
}

// An unset `renderer` renders JSX elements with `jsxRenderer`. `null` keeps a template on files only.
async function render(templates: Array<RegisteredTemplate>, node: TemplateNode[TemplateKind], ctx: TemplateContext, pointer?: string): Promise<void> {
  for (const template of templates) {
    const result = await run(ctx, template.render, node, ctx)
    const renderer = template.renderer !== undefined ? template.renderer : isKubbElement(result) ? jsxRenderer : null
    if (result && !Array.isArray(result) && (result as { kind?: unknown }).kind !== ast.node.kinds.file && !renderer) {
      ctx.warn(`"${template.name}" returned a value without a renderer to write it, so it wrote nothing.`, {
        help: 'Return a `FileNode` or `Array<FileNode>`, or return JSX and leave `renderer` unset.',
      })
    }
    await ctx.dispatch({ result, renderer, pointer })
  }
}

async function renderSchema({ ctx, state, resolved }: { ctx: PluginVisitContext; state: VisitState; resolved: Resolved<SchemaNode> }): Promise<void> {
  const { transformedNode, options } = resolved
  const generatorContext = withPrinter(state, { ...state.context, options })
  await render(state.templates.Schema, transformedNode, generatorContext, transformedNode.pointer)
  await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:schema', transformedNode, generatorContext))
}

async function renderOperation({ ctx, state, resolved }: { ctx: PluginVisitContext; state: VisitState; resolved: Resolved<OperationNode> }): Promise<void> {
  const { transformedNode, options } = resolved
  const generatorContext = withPrinter(state, { ...state.context, options })
  await render(state.templates.Operation, transformedNode, generatorContext, transformedNode.pointer)
  await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:operation', transformedNode, generatorContext))
}

// `from()` gets an operation after the asking plugin's macros, so the input operation with the same pointer stands in for it.
// A demanded schema is already the input node.
function inputOperation({ operations, node }: { operations: ReadonlyArray<OperationNode>; node: OperationNode }): OperationNode {
  return operations.find((candidate) => candidate === node || (node.pointer !== undefined && candidate.pointer === node.pointer)) ?? node
}

// The schemas a demanded node uses need files too, unless the walk renders them already. `exclude` still drops them when they render.
function demandUsedSchemas({ ctx, state, node }: { ctx: PluginVisitContext; state: VisitState; node: SchemaNode | OperationNode }): void {
  if (!state.templates.Schema.length) return
  const byName = schemasByName(ctx)
  // Without a schema list to follow, this returns the node's own references. Each schema demanded here adds its own when it renders.
  for (const name of ast.graph.getUsedNames([node], [])) {
    const schema = byName.get(name)
    if (schema && !state.schemas.has(schema)) state.peer.demand(schema)
  }
}

// Renders a node another plugin asked for with this plugin's macros, templates and rules, except `include`.
async function renderDemanded({ ctx, state, node }: { ctx: PluginVisitContext; state: VisitState; node: SchemaNode | OperationNode }): Promise<void> {
  const { resolver } = state.context
  if (node.kind === 'Operation') {
    const resolved = resolveNode(ctx, resolver, state.macros, inputOperation({ operations: ctx.operations, node }), { skipInclude: true })
    if (!resolved) return
    demandUsedSchemas({ ctx, state, node: resolved.transformedNode })
    await renderOperation({ ctx, state, resolved })
    return
  }
  const resolved = resolveNode(ctx, resolver, state.macros, node, { skipInclude: true })
  if (!resolved) return
  demandUsedSchemas({ ctx, state, node: resolved.transformedNode })
  await renderSchema({ ctx, state, resolved })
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
      const templates = (ctx.memo.get(slot.templates(name)) as Array<RegisteredTemplate> | undefined) ?? []
      if (!templates.length) return
      const ofKind = (kind: TemplateKind) => templates.filter((template) => template.kind === kind)

      const schemas: VisitState['schemas'] = new Map()
      const peer = createPeer({
        kinds: new Set(templates.map((template) => template.kind)),
        schemas,
        rules: (node, skip) => resolveRules(ctx, resolver, node, skip),
      })
      const state: VisitState = {
        context: { ...ctx, resolver, getResolver: ((pluginName: string) => getResolver(pluginName, ctx.memo)) as VisitState['context']['getResolver'] },
        macros: (ctx.memo.get(slot.macros(name)) as Array<Macro> | undefined) ?? [],
        templates: { Schema: ofKind('Schema'), Operation: ofKind('Operation'), Operations: ofKind('Operations') },
        schemas,
        skipped: NO_NAMES,
        peer,
        failed: false,
        operations: [],
        resolvedOperations: new Map(),
        printerFactory: ctx.memo.get(slot.printer(name)) as VisitState['printerFactory'],
        printers: new WeakMap(),
      }
      ctx.memo.set(slot.visit(name), state)
      ctx.memo.set(slot.peer(name), peer)

      if (!state.templates.Schema.length) return

      // Reserve names before generation, with the same macros and filters, so later collisions get suffixes.
      const { skipped, excluded } = skippedSchemaNames({ ctx, state })
      state.skipped = skipped
      peer.excluded = excluded
      for (const node of ctx.schemas) retainSchema(ctx, state, node)

      followSchemaNameRules(ctx, state)
    },
    async 'kubb:plugin:visit:schema'(node, ctx) {
      const state = getState(ctx)
      const resolved = state?.schemas.get(node)
      if (resolved instanceof Error) throw resolved
      if (!state || !resolved) return
      await renderSchema({ ctx, state, resolved })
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
      await renderOperation({ ctx, state, resolved })
    },
    async 'kubb:plugin:visit:end'(ctx) {
      const state = getState(ctx)
      if (!state?.templates.Operations.length) return

      const generatorContext = withPrinter(state, { ...state.context, options: pluginOptions(ctx) })
      await render(state.templates.Operations, ast.factory.createOperations({ operations: state.operations }), generatorContext)
      await withContext(generatorContext, () => ctx.hooks.callHook('kubb:generate:operations', state.operations, generatorContext))
    },
    // Renders the nodes other plugins asked for through `from()` since the last call. They are not in the `Operations`
    // template's list, which ran in `visit:end`.
    async 'kubb:plugin:visit:demand'(ctx) {
      const state = getState(ctx)
      if (!state) return false
      const nodes = state.peer.take()
      for (const node of nodes) await renderDemanded({ ctx, state, node })
      return nodes.length > 0
    },
  }
}
