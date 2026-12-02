import { memo } from '@internals/utils'
import { ast, type Node, type OperationNode, type SchemaNode } from '@kubb/ast'
import type { Filter, Override, Variants } from '@kubb/core'

/** Filters and overrides applied to an operation or schema's options. */
export type ResolveOptionsContext<TOptions> = {
  options: TOptions
  exclude?: Array<Filter>
  include?: Array<Filter>
  override?: Array<Override<TOptions>>
  /**
   * The variant of the node's output to resolve the options for. The result is then that variant's options, or `null`
   * when the rules leave the variant out.
   */
  variant?: string
  /** The plugin's `variants` option, for a `variant` it adds. */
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
  // .match() preserves the behavior of user-supplied global and sticky expressions.
  return value.match(pattern) !== null
}

// Methods match case-insensitively: the typed values are uppercase, older configs use lowercase.
function testMethod(method: string, pattern: string | RegExp): boolean {
  if (typeof pattern === 'string') return memo(methodPatterns, pattern, () => new RegExp(pattern, 'i')).test(method)
  return method.match(pattern.ignoreCase ? pattern : new RegExp(pattern.source, `${pattern.flags}i`)) !== null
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
 * The filter types that match operations rather than schemas: every type except `schemaName`.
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

/** Returns `null` for filtered nodes, and with `variant` for a filtered variant of the node. */
export function resolveOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  const options = resolveNodeOptions(node, context)
  const { variant, variants = [] } = context
  if (options === null || variant === undefined) return options

  const added = resolveVariants(node, { options, variants }).get(variant)
  return resolveVariantOptions(variant, { ...context, options: added ?? options })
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

function matchesVariant(variant: string, filter: Filter): boolean {
  return filter.type === 'variant' && testPattern(variant, filter.pattern)
}

/**
 * The options for one variant of a node's output: `options` are the node's own, and only the `variant` entries of the
 * rules apply. Returns `null` for a variant the rules leave out.
 */
export function resolveVariantOptions<TOptions>(
  variant: string,
  { options, exclude = [], include = [], override = [] }: ResolveOptionsContext<TOptions>,
): TOptions | null {
  if (exclude.some((filter) => matchesVariant(variant, filter))) return null
  const named = include.filter((filter) => filter.type === 'variant')
  if (named.length > 0 && !named.some((filter) => matchesVariant(variant, filter))) return null

  return applyOverride(
    options,
    override.find((filter) => matchesVariant(variant, filter)),
  )
}

/**
 * The variants a plugin's `variants` option adds to a node, by name, with each one's options merged over `options`.
 * The first entry that names a variant decides its options.
 */
export function resolveVariants<TOptions>(
  node: Node,
  { options, variants }: { options: TOptions; variants: ReadonlyArray<Variants<TOptions>> },
): Map<string, TOptions> {
  const resolved = new Map<string, TOptions>()
  for (const entry of variants) {
    const matches =
      node.kind === ast.node.kinds.operation ? matchesOperation(node, entry) : node.kind === ast.node.kinds.schema && matchesSchema(node, entry) === true
    if (!matches) continue
    for (const [name, variant] of Object.entries(entry.variants)) {
      if (!resolved.has(name)) resolved.set(name, variant.options ? applyOverride(options, variant as Override<TOptions>) : options)
    }
  }
  return resolved
}
