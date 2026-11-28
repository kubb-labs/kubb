import { hash } from 'node:crypto'
import { resolve } from 'node:path'
import { memo } from '@internals/utils'
import { ast, type SchemaNode } from '@kubb/ast'
import type { AdapterParseResult } from './createAdapter.ts'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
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
 * A spec that `detectSharedSchemas` already parsed, so the build of its config skips its own parse. It carries the
 * `input`, `document` and `sources` of that one parse, so the build hashes the files this parse read.
 */
export type ParsedSpec = AdapterParseResult & {
  /**
   * When the parse started, in milliseconds. A source saved later is not what the build read.
   */
  startedAt: number
  /**
   * Sends the diagnostics the parse reported to `sink`, and every one it reports later, such as the result of a
   * validation that runs in the background.
   */
  attach: (sink: (diagnostic: Diagnostic) => void) => void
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

/**
 * What `detectSharedSchemas` returns per config: what it shares, plus the spec detection parsed.
 */
export type DetectedSchemas = SharedSchemas & {
  /**
   * The spec as detection parsed it, with the `document` and `sources` of that parse, so configs that share one adapter
   * instance each keep their own. `Kubb.generate` takes it out before the build, so it is not kept for the rest of the
   * run.
   */
  parsed?: ParsedSpec
}

type GroupMember = { config: UserConfig; root: string; index: number }

// Each shared schema name with the indexes of the specs that share it.
type SharedBy = Map<string, Set<number>>

// A shared file imports its refs from the shared directory, so a spec keeps sharing a schema only while it shares every
// ref of that schema too. Dropping one can leave another without its refs, so each drop re-checks only the schemas of
// that spec that reference it, and a name that falls below two specs drops for the rest of them.
function dropUnsharedRefs({ sharedBy, refsBySpec }: { sharedBy: SharedBy; refsBySpec: Array<Map<string, ReadonlyArray<string>>> }): SharedBy {
  const kept: SharedBy = new Map([...sharedBy].map(([name, specIndexes]) => [name, new Set(specIndexes)]))
  // Per spec, each name with the names that reference it.
  const referencedBy = refsBySpec.map((refs) => {
    const index = new Map<string, Array<string>>()
    for (const [name, targets] of refs) {
      for (const target of targets) memo(index, target, () => []).push(name)
    }
    return index
  })
  const pending: Array<[name: string, specIndex: number]> = [...kept].flatMap(([name, specIndexes]) =>
    [...specIndexes].map((specIndex) => [name, specIndex] as [string, number]),
  )
  const recheckReferrers = (name: string, specIndex: number): void => {
    for (const referrer of referencedBy[specIndex]!.get(name) ?? []) pending.push([referrer, specIndex])
  }

  while (pending.length > 0) {
    const [name, specIndex] = pending.pop()!
    const specIndexes = kept.get(name)
    if (!specIndexes?.has(specIndex)) continue
    if (refsBySpec[specIndex]!.get(name)!.every((ref) => kept.get(ref)?.has(specIndex))) continue

    specIndexes.delete(specIndex)
    recheckReferrers(name, specIndex)
    if (specIndexes.size >= 2) continue
    kept.delete(name)
    for (const other of specIndexes) recheckReferrers(name, other)
  }
  return kept
}

/**
 * Holds the diagnostics a parse reports until a build attaches its sink, then forwards every later one to that sink.
 * `report` and `attach` are bound, so they can be passed on as plain functions.
 */
class Relay {
  readonly #buffered: Array<Diagnostic> = []
  #target: ((diagnostic: Diagnostic) => void) | undefined

  readonly report = (diagnostic: Diagnostic): void => {
    if (this.#target) return this.#target(diagnostic)
    this.#buffered.push(diagnostic)
  }

  readonly attach = (sink: (diagnostic: Diagnostic) => void): void => {
    this.#target = sink
    for (const diagnostic of this.#buffered.splice(0)) sink(diagnostic)
  }

  /**
   * Whether a held diagnostic is an error.
   */
  get hasError(): boolean {
    return this.#buffered.some((diagnostic) => Diagnostics.isProblem(diagnostic) && diagnostic.severity === 'error')
  }
}

function createRelay(): Relay {
  return new Relay()
}

// `undefined` when the spec does not parse: the build parses it again and reports why it failed. The parse runs in its
// own diagnostics scope, so the build that takes it over reports what it found. `failed` marks a parse that reported an
// error: the spec is not complete enough to compare.
async function parseSpec({
  config,
  root,
  fileRefs,
  fetch,
}: Pick<GroupMember, 'config' | 'root'> & { fileRefs?: Array<string>; fetch?: typeof globalThis.fetch }): Promise<
  (ParsedSpec & { failed: boolean }) | undefined
> {
  const relay = createRelay()
  const startedAt = Date.now()
  try {
    const source = inputToAdapterSource({ input: config.input, root })
    const result = await Diagnostics.scope(relay.report, () => parseAdapterSource({ adapter: config.adapter!, source, fileRefs, fetch }))
    return { ...result, startedAt, attach: relay.attach, failed: relay.hasError }
  } catch {
    return undefined
  }
}

// Adds each named schema of one spec to `byName` by shape, and returns the names each one references.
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
    const shape = toShape(node)
    const byShape = byName.get(node.name) ?? new Map<string, Set<number>>()
    byName.set(node.name, byShape.set(shape, (byShape.get(shape) ?? new Set<number>()).add(specIndex)))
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
  fileRefs,
  fetch,
}: {
  group: Array<GroupMember>
  result: Array<DetectedSchemas | undefined>
  conflicts: Set<string>
  fileRefs?: Array<string>
  fetch?: typeof globalThis.fetch
}) {
  // Each schema name, with the specs that define it grouped by shape.
  const byName = new Map<string, Map<string, Set<number>>>()
  const refsBySpec: Array<Map<string, ReadonlyArray<string>>> = []
  // Sequential, since configs may share one adapter instance.
  for (const [specIndex, { config, root, index }] of group.entries()) {
    const parsed = await parseSpec({ config, root, fileRefs, fetch })
    if (!parsed) return
    const { failed, ...spec } = parsed
    result[index]!.parsed = spec
    if (failed) return
    refsBySpec.push(indexSchemas({ schemas: spec.input.schemas, specIndex, byName }))
  }

  for (const [name, specIndexes] of dropUnsharedRefs({ sharedBy: pickCandidates({ byName, conflicts }), refsBySpec })) {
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
 * Each entry carries the spec it parsed in `parsed`, so the build does not parse it a second time.
 */
export async function detectSharedSchemas({
  configs,
  hooks,
  fileRefs,
  fetch,
}: {
  configs: Array<UserConfig>
  hooks: Hookable<KubbHooks>
  fileRefs?: Array<string>
  fetch?: typeof globalThis.fetch
}): Promise<Array<DetectedSchemas | undefined>> {
  const groups = new Map<string, Array<GroupMember>>()
  configs.forEach((config, index) => {
    if (!config.shared || !config.adapter) return
    const root = config.root || host.cwd()
    const key = resolve(root, config.shared.path)
    groups.set(key, [...(groups.get(key) ?? []), { config, root, index }])
  })

  const result: Array<DetectedSchemas | undefined> = configs.map(() => undefined)
  const conflicts = new Set<string>()
  for (const group of groups.values()) {
    // Only the first config empties the shared directory, so a later one never deletes what an earlier one wrote.
    const clean = group.some(({ config }) => config.output.clean)
    const written = new Map<string, string>()
    group.forEach(({ index }, i) => {
      result[index] = { names: [], clean: clean && i === 0, written }
    })
    if (group.length < 2) continue
    await detectGroup({ group, result, conflicts, fileRefs, fetch })
  }

  if (conflicts.size > 0) {
    await hooks.callHook('kubb:warn', {
      message: `The specs define these schemas differently: ${[...conflicts].join(', ')}.`,
      info: 'The largest group of specs that define one the same shares it. Every other spec keeps its own copy, with the schemas that reference it.',
    })
  }
  return result
}
