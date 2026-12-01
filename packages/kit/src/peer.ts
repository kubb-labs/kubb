import type { OperationNode, SchemaNode } from '@kubb/ast'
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
 * What one plugin writes for the templates that read it through `from()`. A node its `include` rules leave out is queued
 * when a template asks for it, and the plugin renders the queue in `visit:demand`.
 */
class Peer {
  // Schema names the walk leaves out because only schemas the `exclude` rules drop use them.
  excluded: ReadonlySet<string> = new Set()
  readonly #kinds: PeerOptions['kinds']
  readonly #schemas: PeerOptions['schemas']
  readonly #rules: PeerOptions['rules']
  // Every node queued so far, by pointer, so two plugins asking for one operation render it once.
  readonly #demanded = new Set<string | PeerNode>()
  #queue: Array<PeerNode> = []

  constructor({ kinds, schemas, rules }: PeerOptions) {
    this.#kinds = kinds
    this.#schemas = schemas
    this.#rules = rules
  }

  renders(node: PeerNode): boolean {
    return this.#kinds.has(node.kind === 'Operation' ? 'Operation' : 'Schema')
  }

  /** The options the plugin writes `node` with, which queues a node its walk leaves out. `null` when its `exclude` rules drop `node`. */
  options(node: PeerNode): LocationOptions | null {
    return this.#walked(node) ?? this.#requested(node)
  }

  /** Queues `node` to render after the walk, once. */
  demand(node: PeerNode): void {
    const key = node.pointer ?? node
    if (this.#demanded.has(key)) return
    this.#demanded.add(key)
    this.#queue.push(node)
  }

  /** The nodes queued since the last call. */
  take(): Array<PeerNode> {
    return this.#queue.splice(0)
  }

  #walked(node: PeerNode): LocationOptions | null {
    if (node.kind === 'Operation') return this.#rules(node)
    const kept = this.#schemas.get(node)
    // What the walk stored, so a schema that takes its override from the schema that references it keeps that location.
    return !kept || kept instanceof Error ? null : kept.options
  }

  // A node the walk leaves out is rendered after the walk, whatever the `include` rules say.
  #requested(node: PeerNode): LocationOptions | null {
    if (node.kind !== 'Operation' && this.excluded.has(node.name ?? '')) return null
    const options = this.#rules(node, { skipInclude: true })
    if (options) this.demand(node)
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
