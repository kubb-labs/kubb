import { isObject, toError } from '@internals/utils'
import { ast, type FileNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type GenerationState, readOwnResolver, readResolver } from './generation-state.ts'
import { resolveFile } from './template-file.ts'
import { resolveFrom } from './template-from.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { NormalizedPlugin, RegisteredTemplate, TemplateContext, TemplateKind, TemplateNode } from '../extension/plugin.ts'
import { operationFilterTypes } from '../resolver/filter-options.ts'
import type { Resolver } from '../resolver/resolver.ts'

const NO_NAMES: ReadonlySet<string> = new Set()

/** Whether a template returned files, rather than JSX or a value Kubb cannot write. */
function isFileResult(result: unknown): result is FileNode | Array<FileNode> {
  return Array.isArray(result) || (isObject(result) && result.kind === ast.node.kinds.file)
}

export type Resolved<TNode> = { transformedNode: TNode; options: NormalizedPlugin['options'] }

/** What the walk of one plugin kept, on its `NormalizedPlugin` where other plugins read it. */
export type WalkState = {
  // The resolver is fixed for the whole walk, so reservations and templates agree on names.
  resolver: Resolver
  // One list per kind, so the walk skips the work for a kind no template writes.
  templates: Record<TemplateKind, Array<RegisteredTemplate>>
  schemas: Map<SchemaNode, Resolved<SchemaNode> | Error>
  // Names the walk leaves out whatever the rules say.
  skipped: ReadonlySet<string>
  // Set by the first schema that throws. Later schemas are skipped.
  failed: boolean
  operations: Array<OperationNode>
  // Each operation after its macros and rules, shared by the schema pruning and the operation visit. `undefined` for one the rules leave out.
  resolvedOperations: Map<OperationNode, Resolved<OperationNode> | Error | undefined>
  // Override merges are stable objects, so one context and one printer per matching override.
  contexts: WeakMap<object, TemplateContext>
  // The kept schemas by node or document name, and by name after the macros. Built when a plugin first asks for one.
  walked?: { document: Map<SchemaNode | string, Resolved<SchemaNode>>; renamed: Map<string, Resolved<SchemaNode>> } | undefined
}

function isEmpty(filters: ReadonlyArray<unknown> | undefined): boolean {
  return !filters?.length
}

// Applies the plugin's macros, then its include, exclude and override rules. Returns `undefined` for a node the rules leave out.
function resolveNode<TNode extends SchemaNode | OperationNode>({
  plugin,
  resolver,
  node,
  skipInclude = false,
}: {
  plugin: NormalizedPlugin
  resolver: Resolver
  node: TNode
  skipInclude?: boolean
}): Resolved<TNode> | undefined {
  const transformedNode = ast.macro.apply(node, plugin.macros ?? [])
  const { options } = plugin
  const { exclude, override } = options
  const include = skipInclude ? undefined : options.include
  if (isEmpty(exclude) && isEmpty(include) && isEmpty(override)) return { transformedNode, options }

  const resolved = resolver.default.options<NormalizedPlugin['options']>(transformedNode, { options, exclude, include, override })
  return resolved && { transformedNode, options: resolved }
}

function hasSchemaName(filters: ReadonlyArray<{ type: string }> | undefined): boolean {
  return filters?.some(({ type }) => type === 'schemaName') ?? false
}

function resolveOperation({ ctx, state, node }: { ctx: TemplateContext; state: WalkState; node: OperationNode }): Resolved<OperationNode> | undefined {
  const cached = state.resolvedOperations.get(node)
  if (cached instanceof Error) throw cached
  if (cached || state.resolvedOperations.has(node)) return cached
  try {
    const resolved = resolveNode({ plugin: ctx.plugin, resolver: state.resolver, node })
    state.resolvedOperations.set(node, resolved)
    return resolved
  } catch (caughtError) {
    // Thrown again at this operation's own visit, so the error is reported at its turn.
    state.resolvedOperations.set(node, toError(caughtError))
    throw caughtError
  }
}

function keptOperations({ ctx, state }: { ctx: TemplateContext; state: WalkState }): Array<OperationNode> {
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
function unusedSchemaNames(ctx: TemplateContext, resolver: Resolver, operations: Array<OperationNode>): Set<string> {
  const exclude = ctx.plugin.options.exclude?.filter(({ type }) => type === 'schemaName') ?? []
  const excluded: Array<SchemaNode> = []
  const kept: Array<SchemaNode> = []
  for (const node of ctx.schemas) {
    // The filter list is also the cache key, so these results stay apart from the plugin's own.
    const isExcluded = resolver.default.options(node, { options: exclude, exclude }) === undefined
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
function skippedSchemaNames({ ctx, state }: { ctx: TemplateContext; state: WalkState }): ReadonlySet<string> {
  const { resolver } = state
  const { include, exclude } = ctx.plugin.options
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

// Keeps a schema the rules allow and reserves its name. Returns `undefined` when the rules leave it out.
function retainSchema({
  ctx,
  state,
  node,
  skipInclude = false,
}: {
  ctx: TemplateContext
  state: WalkState
  node: SchemaNode
  skipInclude?: boolean
}): Resolved<SchemaNode> | undefined {
  if (state.failed) return undefined
  const { resolver } = state
  try {
    // Macros run for a skipped schema too, so every plugin sees the same macro calls.
    const resolved = resolveNode({ plugin: ctx.plugin, resolver, node, skipInclude })
    const schemaName = resolved?.transformedNode.name
    if (!resolved || state.skipped.has(schemaName ?? '')) return undefined
    state.schemas.set(node, resolved)
    if (schemaName) resolver.reserveNames([resolver.name(schemaName)])
    return resolved
  } catch (caughtError) {
    // Reported at this node's turn, so the output of earlier schemas stays.
    state.schemas.set(node, toError(caughtError))
    state.failed = true
    return undefined
  }
}

// Calls `visit` for each reference of each schema, read after its macros ran. A schema added to `schemas` meanwhile is walked too.
function followReferences(schemas: Iterable<Resolved<SchemaNode>>, visit: (name: string, from: Resolved<SchemaNode>) => void): void {
  for (const from of schemas) {
    for (const name of ast.graph.getRefNames(from.transformedNode)) visit(name, from)
  }
}

// A schemaName include also keeps the schemas the matched schemas reference, so their imports resolve.
function keepReferenced(ctx: TemplateContext, state: WalkState, kept: Map<string, Resolved<SchemaNode>>): void {
  const inSpec = new Map<string, SchemaNode>()
  for (const node of ctx.schemas) {
    if (node.name) inSpec.set(node.name, node)
  }

  const rejected = new Set<string>()
  followReferences(kept.values(), (name) => {
    if (kept.has(name) || rejected.has(name)) return
    const node = inSpec.get(name)
    const resolved = node && retainSchema({ ctx, state, node, skipInclude: true })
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
function followSchemaNameRules(ctx: TemplateContext, state: WalkState): void {
  const options = ctx.plugin.options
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

// Writes each import of a file that `ctx.from` named relative to the file that has the import, and links each source
// without a pointer to the node its file was generated from.
function toGenerationFiles(
  files: Array<FileNode>,
  { generatedPaths, pointer }: { generatedPaths: ReadonlySet<string>; pointer: string | undefined },
): Array<FileNode> {
  if (!generatedPaths.size && !pointer) return files
  return files.map((file) => ({
    ...file,
    imports: generatedPaths.size
      ? file.imports?.map((node) => (!node.root && generatedPaths.has(node.path) ? { ...node, root: file.path } : node))
      : file.imports,
    sources: pointer ? file.sources.map((source) => (source.pointer ? source : { ...source, pointer })) : file.sources,
  }))
}

/** Renders the templates for `node` and returns their files, which the walk adds to the generation. */
async function render({
  generation,
  templates,
  node,
  ctx,
  pointer,
}: {
  generation: GenerationState
  templates: Array<RegisteredTemplate>
  node: TemplateNode[TemplateKind]
  ctx: TemplateContext
  pointer?: string | undefined
}): Promise<Array<FileNode>> {
  const { renderer } = ctx.plugin
  const files: Array<FileNode> = []
  for (const template of templates) {
    const output = await template.render(node, ctx)
    const result = renderer ? renderer(output) : output
    if (!result) continue

    if (!isFileResult(result)) {
      Diagnostics.warn(`"${template.name}" returned a value that is not JSX or a file, so it wrote nothing.`, {
        help: 'Return JSX, a `FileNode` or `Array<FileNode>`. For JSX, set `jsxImportSource` to `kubb/jsx`.',
      })
      continue
    }

    // Read after the renderer ran, since a printer handler can call `ctx.from` while the JSX renders.
    files.push(...toGenerationFiles(Array.isArray(result) ? result : [result], { generatedPaths: generation.generatedPaths, pointer }))
  }
  return files
}

/**
 * Completes the context `createTemplateContext` made for a plugin with what reads the generation: `getResolver`, `resolver`, `options`,
 * `from`, `file` and `printer`. `options` are the plugin's own, before its override rules.
 */
export function toTemplateContext({
  generation,
  plugin,
  base,
}: {
  generation: GenerationState
  plugin: NormalizedPlugin
  base: Omit<TemplateContext, 'getResolver' | 'resolver' | 'options' | 'from' | 'file' | 'printer'>
}): TemplateContext {
  let printer: { value: unknown } | undefined
  const ctx: TemplateContext = Object.defineProperties(base as TemplateContext, {
    getResolver: {
      enumerable: true,
      value: ((name: string) => readResolver({ build: generation, name, requirePlugin: ctx.requirePlugin })) as TemplateContext['getResolver'],
    },
    resolver: { enumerable: true, get: () => readOwnResolver({ generation, plugin }) },
    options: { enumerable: true, get: () => plugin.options },
    from: { enumerable: true, value: ((source) => resolveFrom({ generation, ctx, source })) as TemplateContext['from'] },
    file: { enumerable: true, value: ((node, options) => resolveFile({ generation, ctx, node, options })) as TemplateContext['file'] },
    // Built on the first read, so a plugin that never renders builds no printer.
    printer: {
      enumerable: true,
      get: () => {
        if (printer) return printer.value
        // Set before the factory runs, so a factory that copies its context reads `undefined` and does not build again.
        const building: { value: unknown } = { value: undefined }
        printer = building
        try {
          building.value = plugin.printer?.(ctx)
        } catch (error) {
          printer = undefined
          throw error
        }
        return building.value
      },
    },
  })

  return ctx
}

// The plugin's context with the options an override rule set, and the printer built from them.
function withOptions({
  generation,
  state,
  base,
  options,
}: {
  generation: GenerationState
  state: WalkState
  base: TemplateContext
  options: NormalizedPlugin['options']
}): TemplateContext {
  const plugin = base.plugin
  if (options === plugin.options) {
    // Built at the first node, where a failing factory is reported.
    // oxlint-disable-next-line typescript/no-meaningless-void-operator -- Reads the getter that builds the printer.
    void base.printer
    return base
  }
  const cached = state.contexts.get(options)
  if (cached) return cached

  // A copy of the descriptors, so `meta`, `schemas` and the other getters keep reading the generation.
  const ctx: TemplateContext = Object.defineProperties({} as TemplateContext, {
    ...Object.getOwnPropertyDescriptors(base),
    options: { enumerable: true, value: options },
    from: { enumerable: true, value: ((source) => resolveFrom({ generation, ctx, source })) as TemplateContext['from'] },
    file: { enumerable: true, value: ((node, fileOptions) => resolveFile({ generation, ctx, node, options: fileOptions })) as TemplateContext['file'] },
    printer: { enumerable: true, writable: true, value: undefined },
  })
  ctx.printer = plugin.printer?.(ctx)
  state.contexts.set(options, ctx)

  return ctx
}

/**
 * Starts the walk of a plugin, before the first node: reserves the names of the schemas its rules keep, with the same
 * macros and filters as the visit, so later collisions get suffixes. The walk state goes on the plugin, where other
 * plugins read it.
 */
export function startWalk({ plugin, ctx }: { plugin: NormalizedPlugin; ctx: TemplateContext }): void {
  const resolver = ctx.resolver
  resolver.setTags(ctx.meta.tags)
  const templates = plugin.templates ?? []
  if (!templates.length) return
  const ofKind = (kind: TemplateKind) => templates.filter((template) => template.kind === kind)

  const state: WalkState = {
    resolver,
    templates: { Schema: ofKind('Schema'), Operation: ofKind('Operation'), Operations: ofKind('Operations') },
    schemas: new Map(),
    skipped: NO_NAMES,
    failed: false,
    operations: [],
    resolvedOperations: new Map(),
    contexts: new WeakMap(),
  }
  plugin.walk = state

  if (!state.templates.Schema.length) return

  state.skipped = skippedSchemaNames({ ctx, state })
  for (const node of ctx.schemas) retainSchema({ ctx, state, node })

  followSchemaNameRules(ctx, state)
}

/**
 * Renders the templates of a plugin for one node. A node of a kind no template writes is skipped, so an adapter can add kinds.
 */
export async function visitNode({
  generation,
  plugin,
  node,
  ctx,
}: {
  generation: GenerationState
  plugin: NormalizedPlugin
  node: SchemaNode | OperationNode
  ctx: TemplateContext
}): Promise<Array<FileNode>> {
  const state = plugin.walk
  if (!state) return []

  if (node.kind === 'Schema') {
    const resolved = state.schemas.get(node)
    if (resolved instanceof Error) throw resolved
    if (!resolved) return []

    const { transformedNode, options } = resolved
    return render({
      generation,
      templates: state.templates.Schema,
      node: transformedNode,
      ctx: withOptions({ generation, state, base: ctx, options }),
      pointer: transformedNode.pointer,
    })
  }
  if (node.kind !== 'Operation') return []

  const pruned = state.resolvedOperations.get(node)
  // A macro that failed while pruning schemas is reported here, even when no operation template runs.
  if (pruned instanceof Error) throw pruned
  if (!state.templates.Operation.length && !state.templates.Operations.length) return []
  const resolved = resolveOperation({ ctx, state, node })
  if (!resolved) return []

  state.operations.push(resolved.transformedNode)
  if (!state.templates.Operation.length) return []

  const { transformedNode, options } = resolved
  return render({
    generation,
    templates: state.templates.Operation,
    node: transformedNode,
    ctx: withOptions({ generation, state, base: ctx, options }),
    pointer: transformedNode.pointer,
  })
}

/**
 * Renders the `Operations` templates of a plugin, once, after the last node.
 */
export async function endWalk({
  generation,
  plugin,
  ctx,
}: {
  generation: GenerationState
  plugin: NormalizedPlugin
  ctx: TemplateContext
}): Promise<Array<FileNode>> {
  const state = plugin.walk
  if (!state?.templates.Operations.length) return []

  return render({
    generation,
    templates: state.templates.Operations,
    node: ast.factory.createOperations({ operations: state.operations }),
    ctx: withOptions({ generation, state, base: ctx, options: plugin.options }),
  })
}
