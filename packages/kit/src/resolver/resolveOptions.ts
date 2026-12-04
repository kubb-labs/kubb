import { memo } from '@internals/utils'
import { ast, type Node, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics, type Filter, type Override, type Variants } from '@kubb/core'
import type { RegisteredTemplate } from '../composables.ts'
import type { TemplateVariant } from '../types.ts'

/** Filters and overrides applied to an operation or schema's options. */
export type ResolveOptionsContext<TOptions> = {
  options: TOptions
  exclude?: Array<Filter>
  include?: Array<Filter>
  override?: Array<Override<TOptions>>
  /**
   * The variant to resolve the options for. The result is that variant's options, or `null` when the rules leave it out.
   */
  variant?: string
  variants?: ReadonlyArray<Variants<TOptions>>
}

const patterns = memo.create<string, RegExp>()
const methodPatterns = memo.create<string, RegExp>()
const nodeCaches = memo.create<object, WeakMap<Node, unknown>>({ weak: true })
// A call without `include` never reads an include-filtered result.
const unfilteredNodeCaches = memo.create<object, WeakMap<Node, unknown>>({ weak: true })
const mergedCaches = memo.create<object, WeakMap<object, unknown>>({ weak: true })

function testPattern(value: string, pattern: string | RegExp): boolean {
  if (typeof pattern === 'string') return memo(patterns, pattern, () => new RegExp(pattern)).test(value)
  // .match() ignores lastIndex for a global expression. A sticky one starts where its last match ended, so reset it.
  if (pattern.sticky) pattern.lastIndex = 0
  return value.match(pattern) !== null
}

// Methods match case-insensitively: the typed values are uppercase, older configs use lowercase.
function testMethod(method: string, pattern: string | RegExp): boolean {
  if (typeof pattern === 'string') return memo(methodPatterns, pattern, () => new RegExp(pattern, 'i')).test(method)
  if (pattern.ignoreCase) return testPattern(method, pattern)
  return method.match(new RegExp(pattern.source, `${pattern.flags}i`)) !== null
}

// Every filter type with a `pattern` that matches operations, so a new one cannot miss its matcher.
const operationMatchers: Record<Exclude<Filter['type'], 'schemaName' | 'extension' | 'variant'>, (node: OperationNode, pattern: string | RegExp) => boolean> = {
  tag: (node, pattern) => node.tags.some((tag) => testPattern(tag, pattern)),
  operationId: (node, pattern) => testPattern(node.operationId, pattern),
  path: (node, pattern) => node.path !== undefined && testPattern(node.path, pattern),
  method: (node, pattern) => node.method !== undefined && testMethod(node.method, pattern),
  contentType: (node, pattern) => node.requestBody?.content?.some((c) => testPattern(c.contentType, pattern)) ?? false,
}

function matchesExtension({ extensions }: OperationNode, { key, value }: Extract<Filter, { type: 'extension' }>): boolean {
  return extensions !== undefined && Object.hasOwn(extensions, key) && (value === undefined || extensions[key] === value)
}

/**
 * The filter types that match operations rather than schemas: every type except `schemaName` and `variant`.
 */
export const operationFilterTypes: ReadonlySet<Filter['type']> = new Set([...(Object.keys(operationMatchers) as Array<Filter['type']>), 'extension'])

function matchesOperation(node: OperationNode, filter: Filter): boolean {
  if (filter.type === 'extension') return matchesExtension(node, filter)
  if (filter.type === 'schemaName' || filter.type === 'variant') return false
  return operationMatchers[filter.type](node, filter.pattern)
}

function matchesSchema(node: SchemaNode, filter: Filter): boolean | null {
  if (filter.type === 'schemaName') return node.name ? testPattern(node.name, filter.pattern) : false
  return null
}

// One object per base options and matched override, so a caller can key a cache on it, such as kit's printer.
function applyOverride<TOptions>(options: TOptions, match: Override<TOptions> | undefined): TOptions {
  if (!match) return options
  const merge = () => ({ ...options, ...match.options })
  // Primitive options cannot be WeakMap keys.
  if (typeof options !== 'object' || options === null) return merge() as TOptions
  return memo(
    memo(mergedCaches, options, () => new WeakMap<object, unknown>()),
    match,
    merge,
  ) as TOptions
}

function operationOptions<TOptions>(node: OperationNode, { options, exclude = [], include, override = [] }: ResolveOptionsContext<TOptions>): TOptions | null {
  if (exclude.some((filter) => matchesOperation(node, filter))) return null
  // An `include` of only variant entries restricts the variants, not the operations.
  const restricts = include && (include.length === 0 || include.some((filter) => filter.type !== 'variant'))
  if (restricts && !include.some((filter) => matchesOperation(node, filter))) return null

  return applyOverride(
    options,
    override.find((filter) => matchesOperation(node, filter)),
  )
}

function schemaOptions<TOptions>(node: SchemaNode, { options, exclude = [], include = [], override = [] }: ResolveOptionsContext<TOptions>): TOptions | null {
  if (exclude.some((filter) => matchesSchema(node, filter) === true)) return null
  const applicable = include.map((filter) => matchesSchema(node, filter)).filter((result) => result !== null)
  if (applicable.length > 0 && !applicable.includes(true)) return null

  return applyOverride(
    options,
    override.find((filter) => matchesSchema(node, filter) === true),
  )
}

function computeOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  if (node.kind === ast.node.kinds.operation) return operationOptions(node, context)
  if (node.kind === ast.node.kinds.schema) return schemaOptions(node, context)
  return context.options
}

/**
 * Returns `null` for filtered nodes, and with `variant` for a filtered variant of the node.
 */
export function resolveOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  const options = resolveNodeOptions(node, context)
  const { variant } = context
  if (options === null || variant === undefined) return options

  return resolveVariants({ node, names: [variant], context: { ...context, options } }).get(variant) ?? null
}

function resolveNodeOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  const { options } = context
  // Primitive options cannot be WeakMap keys.
  if (typeof options !== 'object' || options === null) {
    return computeOptions(node, context)
  }

  const cache = memo(context.include ? nodeCaches : unfilteredNodeCaches, options, () => new WeakMap<Node, unknown>())
  return memo(cache, node, () => computeOptions(node, context)) as TOptions | null
}

function matchesVariant({ variant, filter }: { variant: string; filter: Filter }): boolean {
  return filter.type === 'variant' && testPattern(variant, filter.pattern)
}

/**
 * Returns `true` when `filter` matches the operation or schema `node`. Other nodes match no filter.
 */
export function matchesNode({ node, filter }: { node: Node; filter: Filter }): boolean {
  if (node.kind === ast.node.kinds.operation) return matchesOperation(node, filter)
  return node.kind === ast.node.kinds.schema && matchesSchema(node, filter) === true
}

// The first entry that names a variant decides its options.
function addedVariants<TOptions>({
  node,
  options,
  variants,
}: {
  node: Node
  options: TOptions
  variants: ReadonlyArray<Variants<TOptions>>
}): Map<string, TOptions> {
  const added = new Map<string, TOptions>()
  for (const entry of variants.filter((filter) => matchesNode({ node, filter }))) {
    if (!added.has(entry.name)) added.set(entry.name, entry.options ? applyOverride(options, entry as Override<TOptions>) : options)
  }
  return added
}

function variantOptions<TOptions>({
  variant,
  options,
  context: { exclude = [], include = [], override = [] },
}: {
  variant: string
  options: TOptions
  context: ResolveOptionsContext<TOptions>
}): TOptions | null {
  if (exclude.some((filter) => matchesVariant({ variant, filter }))) return null
  const named = include.filter((filter) => filter.type === 'variant')
  if (named.length > 0 && !named.some((filter) => matchesVariant({ variant, filter }))) return null

  return applyOverride(
    options,
    override.find((filter) => matchesVariant({ variant, filter })),
  )
}

// Setup cannot check a variant's file output against `group`, since a node override can clear it.
function assertVariantOutput({ variant, options }: { variant: string; options: unknown }): void {
  const { output, group } = (options ?? {}) as { output?: { mode?: string }; group?: unknown }
  if (output?.mode !== 'file' || !group) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: `Variant "${variant}" resolves \`output.mode\` to 'file' for a node that has a \`group\`.`,
    help: "A single-file output has nothing to group. Set `group: null` in the variant's options, or give it a directory output.",
    location: { kind: 'config' },
  })
}

// `names` are the variants a template declares. The plugin's `variants` option adds its own.
export function resolveVariants<TOptions>({
  node,
  names,
  context,
}: {
  node: Node
  names: Iterable<string>
  context: ResolveOptionsContext<TOptions>
}): Map<string, TOptions> {
  const { options, variants = [] } = context
  const candidates = new Map<string, TOptions>()
  for (const name of names) candidates.set(name, options)
  for (const [name, added] of addedVariants({ node, options, variants })) candidates.set(name, added)

  const resolved = new Map<string, TOptions>()
  for (const [name, candidate] of candidates) {
    const kept = variantOptions({ variant: name, options: candidate, context })
    if (kept === null) continue
    if (kept !== options) assertVariantOutput({ variant: name, options: kept })
    resolved.set(name, kept)
  }
  return resolved
}

/**
 * The variants the `templates` of the node's kind declare for `node`, read from their `variants` functions.
 */
export function declaredVariants({ templates, ...props }: Parameters<TemplateVariant>[0] & { templates: ReadonlyArray<RegisteredTemplate> }): Array<string> {
  return templates
    .filter((template) => template.kind === props.node.kind)
    .flatMap((template) => Object.entries(template.variants ?? {}).flatMap(([name, matches]) => (matches(props) ? [name] : [])))
}
