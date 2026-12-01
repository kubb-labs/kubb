import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import type { Memo } from '@kubb/core'
import { slot } from './composables.ts'
import type { LocationOptions } from './file.ts'
import type { TemplateKind } from './types.ts'

export type PeerNode = SchemaNode | OperationNode

export type PeerOptions = {
  // Template kinds the plugin renders. A node of another kind gets no file, asked for or not.
  kinds: ReadonlySet<TemplateKind>
  // The schemas the walk renders, by input node, with the options of each. An `Error` marks a schema whose macros threw.
  schemas: ReadonlyMap<SchemaNode, { options: LocationOptions } | Error>
  // The plugin's options for a node after its `include`, `exclude` and `override` rules, or `null` when the rules leave it out.
  rules: (node: PeerNode, skip?: { skipInclude?: boolean }) => LocationOptions | null
}

/**
 * What one plugin writes for the templates that read it through `from()`. A node its `include` rules leave out becomes
 * pending when a template asks for it, and the plugin renders its pending nodes in `visit:pending`.
 */
class Peer {
  // Schema names the walk leaves out because only schemas the `exclude` rules drop use them.
  excluded: ReadonlySet<string> = new Set()
  readonly #kinds: PeerOptions['kinds']
  readonly #schemas: PeerOptions['schemas']
  readonly #rules: PeerOptions['rules']
  // Every node that was ever pending, by pointer, so two plugins asking for one operation render it once.
  readonly #seen = new Set<string | PeerNode>()
  #pending: Array<PeerNode> = []

  constructor({ kinds, schemas, rules }: PeerOptions) {
    this.#kinds = kinds
    this.#schemas = schemas
    this.#rules = rules
  }

  renders(node: PeerNode): boolean {
    return this.#kinds.has(node.kind)
  }

  /** The options the plugin writes `node` with. A node its walk leaves out becomes pending. `null` when its `exclude` rules drop `node`. */
  options(node: PeerNode): LocationOptions | null {
    return this.#walkedOptions(node) ?? this.#pendingOptions(node)
  }

  /** Adds `node` to the pending nodes, once. The plugin renders them after the walk. */
  addPending(node: PeerNode): void {
    const key = node.pointer ?? node
    if (this.#seen.has(key)) return
    this.#seen.add(key)
    this.#pending.push(node)
  }

  /** Hands over the pending nodes and forgets them. */
  takePending(): Array<PeerNode> {
    return this.#pending.splice(0)
  }

  #walkedOptions(node: PeerNode): LocationOptions | null {
    if (node.kind === ast.node.kinds.operation) return this.#rules(node)
    const kept = this.#schemas.get(node)
    // What the walk stored, so a schema that takes its override from the schema that references it keeps that location.
    return !kept || kept instanceof Error ? null : kept.options
  }

  // A node the walk leaves out is rendered after the walk, whatever the `include` rules say.
  #pendingOptions(node: PeerNode): LocationOptions | null {
    if (node.kind === ast.node.kinds.schema && this.excluded.has(node.name ?? '')) return null
    const options = this.#rules(node, { skipInclude: true })
    if (options) this.addPending(node)
    return options
  }
}

export function createPeer(options: PeerOptions) {
  return new Peer(options)
}

/** The peer of `plugin`, which its walk stores in memo. `undefined` for a plugin without templates. */
export function getPeer(memo: Memo, plugin: string) {
  return memo.get(slot.peer(plugin)) as ReturnType<typeof createPeer> | undefined
}
