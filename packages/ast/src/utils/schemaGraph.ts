import { memo } from '@internals/utils'
import { nodeKinds } from '../constants.ts'
import type { Node } from '../nodes/index.ts'
import type { OperationNode } from '../nodes/operation.ts'
import type { WebhookNode } from '../nodes/webhook.ts'
import type { SchemaNode } from '../nodes/schema.ts'
import { collect, visitChildNodes } from '../visitor.ts'
import { resolveRefName } from './refs.ts'

type RefEntry = { name: string; hasPointer: boolean }

const refEntries = memo.create<SchemaNode, ReadonlyArray<RefEntry>>({ weak: true })
const checkRefEntries = memo.create<SchemaNode, ReadonlyArray<RefEntry>>({ weak: true })
const schemaRefs = memo.create<SchemaNode, ReadonlySet<string>>({ weak: true })
const importedRefNames = memo.create<SchemaNode, ReadonlyArray<string>>({ weak: true })
const importedCheckRefNames = memo.create<SchemaNode, ReadonlyArray<string>>({ weak: true })

/**
 * Walks a node's subtree once and lists every ref it holds, in traversal order, as the resolved
 * name plus whether the ref carries a `$ref` pointer. Memoized per node and per `checks` mode, so
 * each helper below scans a schema once.
 */
function collectRefEntries(node: SchemaNode, { checks }: { checks: boolean }): ReadonlyArray<RefEntry> {
  return memo(checks ? checkRefEntries : refEntries, node, () => {
    const entries: Array<RefEntry> = []
    const walk = (current: Node): boolean => {
      if (current.kind === nodeKinds.schema && current.type === 'ref') {
        const name = resolveRefName(current)
        if (name) entries.push({ name, hasPointer: Boolean(current.ref) })
      }
      visitChildNodes(current, walk, { checks })
      return false
    }
    walk(node)
    return entries
  })
}

/**
 * Collects the names of every schema a node's subtree references, resolved with `ast.ref.getName`.
 * Each ref contributes its name only, so the schema it points to is never traversed. Memoized by
 * node identity, so repeated calls on one schema scan it once.
 *
 * @example
 * ```ts
 * collectSchemaRefs(petSchema)
 * // Set { 'Category', 'Tag' }
 * ```
 */
export function collectSchemaRefs(node: SchemaNode): ReadonlySet<string> {
  return memo(schemaRefs, node, () => new Set(collectRefEntries(node, { checks: true }).map((entry) => entry.name)))
}

/**
 * Collects the de-duplicated target names of every pointer-carrying ref in a node's subtree, in
 * first-occurrence order. Memoized by node identity, so `resolver.imports` reads the same result
 * across the ts, zod, and faker plugins instead of re-scanning the same schema per plugin.
 *
 * Only refs that carry a `$ref` pointer count, so a synthesized ref pointing at a sibling in the
 * same file (a union member created by name) is left out. That leaves exactly the set
 * `resolver.imports` emits. Refs inside `conditionals`, `contains` and `content` count only with
 * `checks: true`, for a plugin that prints those checks.
 *
 * @example
 * ```ts
 * collectImportedRefNames(petSchema)
 * // ['Category', 'Tag']
 * ```
 */
export function collectImportedRefNames(node: SchemaNode, { checks = false }: { checks?: boolean } = {}): ReadonlyArray<string> {
  return memo(checks ? importedCheckRefNames : importedRefNames, node, () => [
    ...new Set(collectRefEntries(node, { checks }).flatMap((entry) => (entry.hasPointer ? [entry.name] : []))),
  ])
}

/**
 * Collects the names of all top-level schemas transitively used by a set of operations or schemas.
 * A schema root counts the schemas it references, not itself.
 *
 * An operation uses a schema when its parameters, request body, or responses reference it, directly
 * or through other named schemas. Once a name is added to the result it is not revisited, so
 * reference cycles terminate.
 *
 * Pair it with `include` filters so schemas reachable only from excluded operations stay ungenerated.
 *
 * @example Only generate schemas referenced by included operations
 * ```ts
 * const includedOps = operations.filter((op) => resolver.default.options(op, { options, include }) !== null)
 * const allowed = collectUsedSchemaNames(includedOps, schemas)
 *
 * for (const schema of schemas) {
 *   if (schema.name && !allowed.has(schema.name)) continue
 *   // generate schema
 * }
 * ```
 */
export function collectUsedSchemaNames(roots: ReadonlyArray<OperationNode | WebhookNode | SchemaNode>, schemas: ReadonlyArray<SchemaNode>): Set<string> {
  const schemaMap = new Map<string, SchemaNode>()
  for (const schema of schemas) {
    if (schema.name) schemaMap.set(schema.name, schema)
  }

  const result = new Set<string>()

  function visitSchema(schema: SchemaNode): void {
    for (const name of collectSchemaRefs(schema)) {
      if (!result.has(name)) {
        result.add(name)
        const namedSchema = schemaMap.get(name)
        if (namedSchema) visitSchema(namedSchema)
      }
    }
  }

  for (const root of roots) {
    for (const schema of collect<SchemaNode>(root, { depth: 'shallow', schema: (node) => node })) {
      visitSchema(schema)
    }
  }

  return result
}

/**
 * Finds every schema that takes part in a circular dependency chain, including direct self-loops.
 *
 * Wrap the returned schema positions in a deferred construct (a lazy getter or `z.lazy(() => …)`) so
 * the generated code does not recurse forever. Refs are followed by name only, so the cost stays linear in the size
 * of the schema graph. The result lists names in the order of `schemas`.
 *
 * @note Call this once on the full graph, then check a schema's `ast.graph.getRefNames` against the result.
 */
export function findCircularSchemas(schemas: ReadonlyArray<SchemaNode>): Set<string> {
  const graph = new Map<string, ReadonlySet<string>>()
  for (const schema of schemas) {
    if (schema.name) graph.set(schema.name, collectSchemaRefs(schema))
  }

  const circular = createCycleFinder(graph).find()

  return new Set([...graph.keys()].filter((name) => circular.has(name)))
}

type Frame = { name: string; edges: Iterator<string> }

// Tarjan's algorithm with an explicit stack, so a long ref chain cannot overflow the call stack.
// A name is circular when its component has more than one member or it references itself.
class CycleFinder {
  readonly #graph: ReadonlyMap<string, ReadonlySet<string>>
  readonly #index = new Map<string, number>()
  readonly #lowLink = new Map<string, number>()
  readonly #onStack = new Set<string>()
  readonly #componentStack: Array<string> = []
  readonly #frames: Array<Frame> = []
  readonly #circular = new Set<string>()

  constructor(graph: ReadonlyMap<string, ReadonlySet<string>>) {
    this.#graph = graph
  }

  find(): Set<string> {
    for (const root of this.#graph.keys()) {
      if (!this.#index.has(root)) this.#walk(root)
    }
    return this.#circular
  }

  #walk(root: string): void {
    this.#enter(root)
    while (this.#frames.length > 0) {
      const frame = this.#frames[this.#frames.length - 1]!
      const step = frame.edges.next()
      if (step.done) {
        this.#leave(frame)
        continue
      }
      this.#follow({ frame, next: step.value })
    }
  }

  #enter(name: string): void {
    this.#index.set(name, this.#index.size)
    this.#lowLink.set(name, this.#index.size - 1)
    this.#componentStack.push(name)
    this.#onStack.add(name)
    this.#frames.push({ name, edges: this.#graph.get(name)!.values() })
  }

  #follow({ frame, next }: { frame: Frame; next: string }): void {
    if (!this.#graph.has(next)) return
    if (!this.#index.has(next)) return this.#enter(next)
    if (this.#onStack.has(next)) this.#lower({ name: frame.name, value: this.#index.get(next)! })
  }

  #lower({ name, value }: { name: string; value: number }): void {
    this.#lowLink.set(name, Math.min(this.#lowLink.get(name)!, value))
  }

  #leave(frame: Frame): void {
    this.#frames.pop()
    const parent = this.#frames[this.#frames.length - 1]
    if (parent) this.#lower({ name: parent.name, value: this.#lowLink.get(frame.name)! })
    if (this.#lowLink.get(frame.name) === this.#index.get(frame.name)) this.#closeComponent(frame.name)
  }

  #closeComponent(root: string): void {
    const component: Array<string> = []
    let member: string
    do {
      member = this.#componentStack.pop()!
      this.#onStack.delete(member)
      component.push(member)
    } while (member !== root)

    if (component.length > 1 || this.#graph.get(root)!.has(root)) {
      for (const name of component) this.#circular.add(name)
    }
  }
}

function createCycleFinder(graph: ReadonlyMap<string, ReadonlySet<string>>): CycleFinder {
  return new CycleFinder(graph)
}
