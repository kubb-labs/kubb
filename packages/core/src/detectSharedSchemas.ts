import { type Harness, resolveHarness } from './harness/Harness.ts'
import { hash } from 'node:crypto'
import { resolve } from 'node:path'
import { ast, type InputNode, type SchemaNode } from '@kubb/ast'
import type { Hookable } from './hookable.ts'
import { host } from './host.ts'
import { inputToAdapterSource, parseAdapterSource } from './input.ts'
import type { KubbHooks, UserConfig } from './types.ts'

// Skips the target a ref embeds, so recursive schemas serialize and only the ref itself is compared. Hashed, so
// comparing many large specs holds one digest per schema, not its JSON. Vendor extensions are skipped too: a shared file
// they change is still reported through `written`.
function toShape(node: SchemaNode): string {
  const json = JSON.stringify(node, function (key, value) {
    return (key === 'schema' && this.type === 'ref') || (key === 'extensions' && this.kind === 'Schema') ? undefined : value
  })
  return hash('sha256', json)
}

/**
 * What one config of a `defineConfig([...])` array shares with the others.
 */
export type SharedSchemas = {
  /**
   * The names of the shared schemas this config's spec defines.
   */
  names: Array<string>
  /**
   * Empties `shared.path` before this config writes. Set on the first config of each shared directory when any of them
   * sets `output.clean`, so a later config never deletes what an earlier one wrote.
   */
  clean: boolean
  /**
   * A digest of each file the configs of this shared directory have written under it in this run, keyed by file path,
   * so a config that writes one differently is reported.
   */
  written: Map<string, string>
}

type GroupMember = { config: UserConfig; root: string; index: number }

// Each shared schema name with the indexes of the specs that share it.
type SharedBy = Map<string, Set<number>>

// A shared file imports its refs from the shared directory, so a spec keeps sharing a schema only while it shares every
// ref of that schema too. Dropping one can leave another without its refs, so this runs again until nothing drops.
function dropUnsharedRefs({ sharedBy, refsBySpec }: { sharedBy: SharedBy; refsBySpec: Array<Map<string, ReadonlyArray<string>>> }): SharedBy {
  const kept: SharedBy = new Map()
  let dropped = false
  for (const [name, specIndexes] of sharedBy) {
    const withSharedRefs = new Set([...specIndexes].filter((index) => refsBySpec[index]!.get(name)!.every((ref) => sharedBy.get(ref)?.has(index))))
    dropped ||= withSharedRefs.size !== specIndexes.size
    if (withSharedRefs.size >= 2) kept.set(name, withSharedRefs)
  }
  return dropped ? dropUnsharedRefs({ sharedBy: kept, refsBySpec }) : kept
}

// `undefined` when the spec does not parse: the build parses it again and reports why it failed.
async function parseSpec({
  config,
  root,
  harness,
  fileRefs,
  fetch,
}: Pick<GroupMember, 'config' | 'root'> & { harness?: Harness; fileRefs?: Array<string>; fetch?: typeof globalThis.fetch }): Promise<InputNode | undefined> {
  try {
    return await parseAdapterSource({
      adapter: config.adapter!,
      source: inputToAdapterSource({ input: config.input, root }),
      harness: resolveHarness({ config: { ...config, root }, harness }),
      fileRefs,
      fetch,
    })
  } catch {
    return undefined
  }
}

// Fills `names` on the entries of one shared directory, and adds the names its configs define differently to `conflicts`.
async function detectGroup({
  group,
  result,
  conflicts,
  harness,
  fileRefs,
  fetch,
}: {
  group: Array<GroupMember>
  result: Array<SharedSchemas | undefined>
  conflicts: Set<string>
  harness?: Harness
  fileRefs?: Array<string>
  fetch?: typeof globalThis.fetch
}) {
  // Each schema name, with the specs that define it grouped by shape.
  const byName = new Map<string, Map<string, Set<number>>>()
  const refsBySpec: Array<Map<string, ReadonlyArray<string>>> = []
  // Sequential, since configs may share one adapter instance.
  for (const [specIndex, { config, root }] of group.entries()) {
    const input = await parseSpec({ config, root, harness, fileRefs, fetch })
    if (!input) return

    const refs = new Map<string, ReadonlyArray<string>>()
    for (const node of input.schemas) {
      if (!node.name) continue
      refs.set(node.name, ast.graph.getImportedNames(node))
      const shape = toShape(node)
      const byShape = byName.get(node.name) ?? new Map<string, Set<number>>()
      byName.set(node.name, byShape.set(shape, (byShape.get(shape) ?? new Set<number>()).add(specIndex)))
    }
    refsBySpec.push(refs)
  }

  // The largest group of specs that define a name the same shares it, the first group on a tie.
  const candidates: SharedBy = new Map()
  for (const [name, byShape] of byName) {
    if (byShape.size > 1) conflicts.add(name)
    const largest = [...byShape.values()].reduce((best, next) => (next.size > best.size ? next : best))
    if (largest.size >= 2) candidates.set(name, largest)
  }

  for (const [name, specIndexes] of dropUnsharedRefs({ sharedBy: candidates, refsBySpec })) {
    for (const specIndex of specIndexes) result[group[specIndex]!.index]!.names.push(name)
  }
}

/**
 * Works out what the configs of a `defineConfig([...])` array share. Returns one entry per config, in order, that
 * `Kubb.generate` hands to its build, and `undefined` for a config without `shared`. Configs are compared per shared directory. A
 * schema is shared by the largest group of two or more configs that define it identically, the first group on a tie. A
 * config shares it only when it also shares every schema it references. Schemas the configs define differently are
 * reported as `kubb:warn`. When any config of a shared directory sets `output.clean`, the first one empties it.
 *
 * shortcut: each build parses its spec again, so a URL or git branch that changes between the two parses can leave a
 * stale list, pass the parsed spec to the build if that shows up.
 */
export async function detectSharedSchemas({
  configs,
  hooks,
  harness,
  fileRefs,
  fetch,
}: {
  configs: Array<UserConfig>
  hooks: Hookable<KubbHooks>
  harness?: Harness
  fileRefs?: Array<string>
  fetch?: typeof globalThis.fetch
}): Promise<Array<SharedSchemas | undefined>> {
  const groups = new Map<string, Array<GroupMember>>()
  configs.forEach((config, index) => {
    if (!config.shared || !config.adapter) return
    const root = config.root || host.cwd()
    const key = resolve(root, config.shared.path)
    groups.set(key, [...(groups.get(key) ?? []), { config, root, index }])
  })

  const result: Array<SharedSchemas | undefined> = configs.map(() => undefined)
  const conflicts = new Set<string>()
  for (const group of groups.values()) {
    // Only the first config empties the shared directory, so a later one never deletes what an earlier one wrote.
    const clean = group.some(({ config }) => config.output.clean)
    const written = new Map<string, string>()
    group.forEach(({ index }, i) => {
      result[index] = { names: [], clean: clean && i === 0, written }
    })
    if (group.length < 2) continue
    await detectGroup({ group, result, conflicts, harness, fileRefs, fetch })
  }

  if (conflicts.size > 0) {
    await hooks.callHook('kubb:warn', {
      message: `The specs define these schemas differently: ${[...conflicts].join(', ')}.`,
      info: 'The largest group of specs that define one the same shares it. Every other spec keeps its own copy, with the schemas that reference it.',
    })
  }
  return result
}
