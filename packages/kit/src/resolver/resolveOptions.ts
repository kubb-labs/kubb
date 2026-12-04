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
  /**
   * The variants the plugin's templates declare for the node, given its options. A `variant` other than `default` that
   * neither these nor `variants` name resolves to `null`. The resolver fills it in from the plugin's templates.
   * Without it, or when it returns `undefined`, every name passes this check.
   */
  declaredVariants?: (node: Node, options: TOptions) => Iterable<string> | undefined
}

/**
 * The variant of a node's output that every template writes without naming one.
 */
export const DEFAULT_VARIANT = 'default'

const patterns = memo.create<string, RegExp>()
const methodPatterns = memo.create<string, RegExp>()
type NodeCache = WeakMap<Node, unknown>
// Node results per options object and per `exclude`, `include` and `override` list, so other rules never read them.
const nodeCaches = memo.create<object, WeakMap<object, WeakMap<object, WeakMap<object, NodeCache>>>>({ weak: true })
// Stands in for a rule list the call leaves out.
const NO_RULES: object = {}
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
  // An empty `include`, or one of only variant entries, keeps every operation, as it keeps every schema.
  const restricts = include?.some((filter) => filter.type !== 'variant')
  if (restricts && !include?.some((filter) => matchesOperation(node, filter))) return null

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
 * Returns `null` for filtered nodes. With `variant`, returns `null` when the rules leave the variant out, or when it is
 * not `default` and neither a template nor the `variants` option declares it for the node.
 */
export function resolveOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  const options = resolveNodeOptions(node, context)
  const { variant, declaredVariants } = context
  if (options === null || variant === undefined) return options

  const declared = variant === DEFAULT_VARIANT || isDeclared(variant, declaredVariants?.(node, options))
  return resolveVariants(node, declared ? [variant] : [], { ...context, options }).get(variant) ?? null
}

// `undefined` names mean the caller cannot tell, so the name passes.
function isDeclared(variant: string, names: Iterable<string> | undefined): boolean {
  return names === undefined || [...names].includes(variant)
}

function nodeCache<TOptions>(options: object, { exclude, include, override }: ResolveOptionsContext<TOptions>): NodeCache {
  const byExclude = memo(nodeCaches, options, () => new WeakMap())
  const byInclude = memo(byExclude, exclude ?? NO_RULES, () => new WeakMap())
  const byOverride = memo(byInclude, include ?? NO_RULES, () => new WeakMap())
  return memo(byOverride, override ?? NO_RULES, () => new WeakMap())
}

function resolveNodeOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | null {
  const { options } = context
  // Primitive options cannot be WeakMap keys.
  if (typeof options !== 'object' || options === null) {
    return computeOptions(node, context)
  }

  return memo(nodeCache(options, context), node, () => computeOptions(node, context)) as TOptions | null
}

function matchesVariant(variant: string, filter: Filter): boolean {
  return filter.type === 'variant' && testPattern(variant, filter.pattern)
}

// A `variants` entry applies to the operations or schemas its filter matches.
function matchesNode(node: Node, filter: Filter): boolean {
  if (node.kind === ast.node.kinds.operation) return matchesOperation(node, filter)
  return node.kind === ast.node.kinds.schema && matchesSchema(node, filter) === true
}

// The variants the plugin's `variants` option adds to a node, by name. The first entry that names a variant decides its options.
function addedVariants<TOptions>(node: Node, options: TOptions, variants: ReadonlyArray<Variants<TOptions>>): Map<string, TOptions> {
  const added = new Map<string, TOptions>()
  for (const entry of variants.filter((filter) => matchesNode(node, filter))) {
    for (const [name, variant] of Object.entries(entry.variants)) {
      if (!added.has(name)) added.set(name, variant.options ? applyOverride(options, variant as Override<TOptions>) : options)
    }
  }
  return added
}

// One variant's options after the `variant` entries of the rules, or `null` when they leave the variant out.
function variantOptions<TOptions>(
  variant: string,
  options: TOptions,
  { exclude = [], include = [], override = [] }: ResolveOptionsContext<TOptions>,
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
 * The options of each variant of a node the rules keep, by name. `names` are the variants to resolve, such as `default`
 * and the ones a template declares, and the plugin's `variants` option adds its own. `options` are the node's own.
 */
export function resolveVariants<TOptions>(node: Node, names: Iterable<string>, context: ResolveOptionsContext<TOptions>): Map<string, TOptions> {
  const { options, variants = [] } = context
  const candidates = new Map<string, TOptions>()
  for (const name of names) candidates.set(name, options)
  for (const [name, added] of addedVariants(node, options, variants)) candidates.set(name, added)

  const resolved = new Map<string, TOptions>()
  for (const [name, candidate] of candidates) {
    const kept = variantOptions(name, candidate, context)
    if (kept !== null) resolved.set(name, kept)
  }
  return resolved
}
