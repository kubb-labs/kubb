import { memo } from '@internals/utils'
import { ast, type Node, type OperationNode, type SchemaNode } from '@kubb/ast'
import type { Filter, Override } from '../plugin/plugin.ts'

/** Filters and overrides applied to an operation or schema's options. */
export type ResolveOptionsContext<TOptions> = {
  options: TOptions
  exclude?: Array<Filter> | undefined
  include?: Array<Filter> | undefined
  override?: Array<Override<TOptions>> | undefined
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

// What the filters read. A node without the field never matches, so a new node kind needs no code here.
type FilterFields = Pick<Node, 'kind'> & Partial<Pick<OperationNode, 'tags' | 'operationId' | 'path' | 'method' | 'requestBody' | 'extensions'>>

// Every filter type with a `pattern` that matches operations, so a new one cannot miss its matcher.
const operationMatchers: Record<Exclude<Filter['type'], 'schemaName' | 'extension'>, (node: FilterFields, pattern: string | RegExp) => boolean> = {
  tag: (node, pattern) => node.tags?.some((tag) => testPattern(tag, pattern)) ?? false,
  operationId: (node, pattern) => node.operationId !== undefined && testPattern(node.operationId, pattern),
  path: (node, pattern) => node.path !== undefined && testPattern(node.path, pattern),
  method: (node, pattern) => node.method !== undefined && testMethod(node.method, pattern),
  contentType: (node, pattern) => node.requestBody?.content?.some((c) => testPattern(c.contentType, pattern)) ?? false,
}

function matchesExtension({ extensions }: FilterFields, { key, value }: Extract<Filter, { type: 'extension' }>): boolean {
  return extensions !== undefined && Object.hasOwn(extensions, key) && (value === undefined || extensions[key] === value)
}

/**
 * The filter types that match operations rather than schemas: every type except `schemaName`.
 */
export const operationFilterTypes: ReadonlySet<Filter['type']> = new Set([...(Object.keys(operationMatchers) as Array<Filter['type']>), 'extension'])

function matchesNode(node: FilterFields, filter: Filter): boolean {
  if (filter.type === 'extension') return matchesExtension(node, filter)
  if (filter.type === 'schemaName') return false
  return operationMatchers[filter.type](node, filter.pattern)
}

// `undefined` for a filter that reads operations, which says nothing about a schema.
function matchesSchema(node: SchemaNode, filter: Filter): boolean | undefined {
  if (filter.type === 'schemaName') return node.name ? testPattern(node.name, filter.pattern) : false
  return undefined
}

// One object per base options and matched override, so a caller can key a cache on it, such as the printer.
function applyOverride<TOptions>(options: TOptions, match: Override<TOptions> | undefined): TOptions {
  if (!match) return options
  const merge = () => ({ ...options, ...match.options })
  // Primitive options cannot be WeakMap keys.
  if (typeof options !== 'object' || options === null) return merge()
  return memo(
    memo(mergedCaches, options, () => new WeakMap<object, unknown>()),
    match,
    merge,
  ) as TOptions
}

function nodeOptions<TOptions>(node: FilterFields, { options, exclude = [], include, override = [] }: ResolveOptionsContext<TOptions>): TOptions | undefined {
  if (exclude.some((filter) => matchesNode(node, filter))) return undefined
  if (include?.length && !include.some((filter) => matchesNode(node, filter))) return undefined

  return applyOverride(
    options,
    override.find((filter) => matchesNode(node, filter)),
  )
}

function schemaOptions<TOptions>(
  node: SchemaNode,
  { options, exclude = [], include = [], override = [] }: ResolveOptionsContext<TOptions>,
): TOptions | undefined {
  if (exclude.some((filter) => matchesSchema(node, filter) === true)) return undefined
  const applicable = include.map((filter) => matchesSchema(node, filter)).filter((result) => result !== undefined)
  if (applicable.length > 0 && !applicable.includes(true)) return undefined

  return applyOverride(
    options,
    override.find((filter) => matchesSchema(node, filter) === true),
  )
}

function computeOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | undefined {
  if (node.kind === ast.node.kinds.schema) return schemaOptions(node, context)
  return nodeOptions(node, context)
}

/** Returns `undefined` for filtered nodes. */
export function resolveOptions<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | undefined {
  const { options } = context
  // Primitive options cannot be WeakMap keys.
  if (typeof options !== 'object' || options === null) {
    return computeOptions(node, context)
  }

  const cache = memo(context.include ? nodeCaches : unfilteredNodeCaches, options, () => new WeakMap<Node, unknown>())
  return memo(cache, node, () => computeOptions(node, context)) as TOptions | undefined
}
