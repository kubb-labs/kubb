import { hash } from 'node:crypto'
import { resolve } from 'node:path'
import { defined, memo } from '@internals/utils'
import { configProblem } from '../output/output-tools.ts'
import { ast, type InputNode, type SchemaNode } from '@kubb/ast'
import type { GitInputOptions } from '../input/git-input.ts'
import type { Run } from '../run/create-run.ts'
import { eventName } from '../run/events.ts'
import { host } from '../run/host.ts'
import { inputToAdapterSource, parseAdapterSource } from '../input/input.ts'
import type { UserConfig } from '../config/config.ts'
import type { Adapter } from '../extension/adapter.ts'

// Hashed, so comparing many large specs holds one digest per schema, not its JSON. JSON leaves out the target of a ref, so
// only the ref itself is compared. Vendor extensions are skipped too: a shared file they change is still reported through
// `written`.
function toShape(node: SchemaNode): string {
  const json = JSON.stringify(node, function (key, value) {
    return key === 'extensions' && this.kind === 'Schema' ? undefined : value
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
   * sets `output.clean`, so a later config never deletes what an earlier one wrote. Off for the whole directory when a
   * spec fails to parse.
   */
  clean: boolean
  /**
   * A digest of each file the configs of this shared directory have written under it in this run, keyed by file path,
   * so a config that writes one differently is reported.
   */
  written: Map<string, string>
}

type GroupMember = { config: UserConfig; adapter: Adapter; root: string; index: number }

// Each shared schema name with the indexes of the specs that share it.
type SharedBy = Map<string, Set<number>>

// A shared file imports its refs from the shared directory, so a spec keeps sharing a schema only while it shares every
// ref of that schema too. Dropping one can leave another without its refs, so this repeats until nothing drops.
function dropUnsharedRefs({ sharedBy, refsBySpec }: { sharedBy: SharedBy; refsBySpec: Array<Map<string, ReadonlyArray<string>>> }): SharedBy {
  let current = sharedBy
  for (;;) {
    const kept: SharedBy = new Map()
    let dropped = false
    for (const [name, specIndexes] of current) {
      const withSharedRefs = new Set(
        [...specIndexes].filter((index) => defined(defined(refsBySpec[index]).get(name)).every((ref) => current.get(ref)?.has(index))),
      )
      dropped ||= withSharedRefs.size !== specIndexes.size
      if (withSharedRefs.size >= 2) kept.set(name, withSharedRefs)
    }
    if (!dropped) return kept
    current = kept
  }
}

// `undefined` when the config is not valid or its spec does not parse: the generation checks both again and reports why it failed.
async function parseSpec({
  config,
  adapter,
  root,
  git,
}: Pick<GroupMember, 'config' | 'adapter' | 'root'> & { git?: GitInputOptions | undefined }): Promise<InputNode | undefined> {
  try {
    // Checked before the read, so a file or URL that a removed `security` option refused is never opened.
    if (configProblem(config)) return undefined
    const parsed = await parseAdapterSource({
      adapter,
      source: inputToAdapterSource({ input: config.input, root }),
      git,
    })
    return parsed.node
  } catch {
    return undefined
  }
}

function indexSchemas({
  schemas,
  specIndex,
  byName,
}: {
  schemas: ReadonlyArray<SchemaNode>
  specIndex: number
  byName: Map<string, Map<string, Set<number>>>
}): Map<string, ReadonlyArray<string>> {
  const refs = new Map<string, ReadonlyArray<string>>()
  for (const node of schemas) {
    if (!node.name) continue
    refs.set(node.name, ast.graph.getImportedNames(node))
    const byShape = memo(byName, node.name, () => new Map<string, Set<number>>())
    memo(byShape, toShape(node), () => new Set<number>()).add(specIndex)
  }
  return refs
}

// The largest group of specs that define a name the same shares it, the first group on a tie.
function pickCandidates({ byName, conflicts }: { byName: Map<string, Map<string, Set<number>>>; conflicts: Set<string> }): SharedBy {
  const candidates: SharedBy = new Map()
  for (const [name, byShape] of byName) {
    if (byShape.size > 1) conflicts.add(name)
    const largest = [...byShape.values()].reduce((best, next) => (next.size > best.size ? next : best))
    if (largest.size >= 2) candidates.set(name, largest)
  }
  return candidates
}

// Fills `names` on the entries of one shared directory, and adds the names its configs define differently to `conflicts`.
async function detectGroup({
  group,
  result,
  conflicts,
  git,
}: {
  group: Array<GroupMember>
  result: Array<SharedSchemas | undefined>
  conflicts: Set<string>
  git?: GitInputOptions | undefined
}) {
  // Each schema name, with the specs that define it grouped by shape.
  const byName = new Map<string, Map<string, Set<number>>>()
  const refsBySpec: Array<Map<string, ReadonlyArray<string>>> = []
  // Sequential, since configs may share one adapter instance.
  for (const [specIndex, { config, adapter, root }] of group.entries()) {
    const input = await parseSpec({ config, adapter, root, git })
    if (!input) {
      // The failing config keeps its previous output, which can still import from the shared directory.
      for (const { index } of group) defined(result[index]).clean = false
      return
    }
    refsBySpec.push(indexSchemas({ schemas: input.schemas, specIndex, byName }))
  }

  for (const [name, specIndexes] of dropUnsharedRefs({ sharedBy: pickCandidates({ byName, conflicts }), refsBySpec })) {
    for (const specIndex of specIndexes) defined(result[defined(group[specIndex]).index]).names.push(name)
  }
}

/**
 * Works out what the configs of a `defineConfig([...])` array share. Returns one entry per config, in order, that
 * `MultiKubb` hands to its generation, and `undefined` for a config without `shared`. Configs are compared per shared directory. A
 * schema is shared by the largest group of two or more configs that define it identically, the first group on a tie. A
 * config shares it only when it also shares every schema it references. Schemas the configs define differently are
 * reported as a warning. When any config of a shared directory sets `output.clean`, the first one empties it,
 * unless a spec of that directory fails to parse.
 *
 * Each generation parses its spec again, so memory holds one parsed spec at a time.
 */
export async function detectSharedSchemas({
  configs,
  run,
  git,
}: {
  configs: Array<UserConfig>
  run: Run
  git?: GitInputOptions | undefined
}): Promise<Array<SharedSchemas | undefined>> {
  const groups = new Map<string, Array<GroupMember>>()
  configs.forEach((config, index) => {
    if (!config.shared || !config.adapter) return
    const root = config.root || host.cwd()
    const key = resolve(root, config.shared.path)
    groups.set(key, [...(groups.get(key) ?? []), { config, adapter: config.adapter, root, index }])
  })

  const result: Array<SharedSchemas | undefined> = configs.map(() => undefined)
  const conflicts = new Set<string>()
  for (const group of groups.values()) {
    // Only the first config empties the shared directory, so a later one never deletes what an earlier one wrote.
    const clean = group.some(({ config }) => config.output?.clean)
    const written = new Map<string, string>()
    group.forEach(({ index }, i) => {
      result[index] = { names: [], clean: clean && i === 0, written }
    })
    if (group.length < 2) continue
    await detectGroup({ group, result, conflicts, git })
  }

  if (conflicts.size > 0) {
    const message =
      `The specs define these schemas differently: ${[...conflicts].join(', ')}. The largest group of specs that define one the same shares it. ` +
      'Every other spec keeps its own copy, with the schemas that reference it.'
    run.emit({ type: eventName.message, data: { level: 'warn', message } })
  }
  return result
}
