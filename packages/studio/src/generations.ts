import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import process from 'node:process'
import { inParallel, isPathInside, isRealPathInside } from '@internals/utils'
import { ast, type InputNode } from '@kubb/ast'
import { type Config, type Diagnostic, Diagnostics, fsStorage, getInputKind, Hookable, Kubb, type KubbHooks, type Storage } from '@kubb/core'
import { createCodeIndexer } from './codeIndex.ts'
import { type CodeIndex, type FilePage, type ReadFilesResult } from './protocol.ts'

const READ_CONCURRENCY = 50
const MB = 1024 * 1024
const INDEX_KEY = 'studio/generations.json'

/**
 * Files a run produced, or the output directory held, keyed by path relative to `root`.
 */
export type SourceFiles = { storage: Storage; root: string; paths: Set<string> }

/**
 * The path form {@link SourceFiles} keys on: relative to `root`, with forward slashes.
 */
export function relativeStoragePath({ root, filePath }: { root: string; filePath: string }): string {
  return (isAbsolute(filePath) ? relative(resolve(root), filePath) : filePath).replaceAll('\\', '/')
}

/**
 * A set as kept in the store.
 */
export type KeptSet = {
  /**
   * The paths a read is checked against. Empty when the set was too large to keep its content.
   */
  paths: Array<string>
  hashes: Record<string, string>
  bytes: number
}

export type KeptGeneration = {
  jobId: string
  initial?: boolean
  /** When the store took it, in epoch milliseconds. Absent on an index written before it existed. */
  keptAt?: number
  output: KeptSet
  inputBytes?: number
}

/**
 * The content fingerprint Studio compares snapshots by. Agent runs and CI uploads must agree on it.
 */
export const hashOf = (content: string) => createHash('sha1').update(content).digest('hex').slice(0, 16)

/**
 * The bytes `entries` keep on disk: output, written files, and kept input.
 */
const totalBytes = (entries: Array<KeptGeneration>) => entries.reduce((sum, { output, inputBytes }) => sum + output.bytes + (inputBytes ?? 0), 0)

function positiveNumber(value: string | undefined): number | undefined {
  const parsed = Number(value)
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

/**
 * How many generations an agent keeps and how large they may get, read from
 * `KUBB_AGENT_MAX_GENERATIONS` and `KUBB_AGENT_MAX_GENERATIONS_MB`.
 * An unset or invalid value keeps the default.
 */
export function resolveGenerationLimits(): { maxCount: number; maxMb: number } {
  return {
    maxCount: Math.max(1, Math.floor(positiveNumber(process.env.KUBB_AGENT_MAX_GENERATIONS) ?? 8)),
    maxMb: positiveNumber(process.env.KUBB_AGENT_MAX_GENERATIONS_MB) ?? 100,
  }
}

/**
 * Folds error-severity diagnostics into one thrown error so logs name the failing plugin or pass.
 */
export function generationFailure(diagnostics: ReadonlyArray<Diagnostic>): Error {
  const reasons = diagnostics
    .filter(Diagnostics.isProblem)
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => (diagnostic.plugin ? `${diagnostic.plugin}: ${diagnostic.message}` : diagnostic.message))

  if (!reasons.length) return new Error('Generation failed')

  return new Error(`Generation failed: ${reasons.length} error${reasons.length === 1 ? '' : 's'}: ${reasons.join('; ')}`)
}

/**
 * Generates the config at `only` and returns the files it produced. It shares schemas with the other `configs` that set
 * the same `shared.path`. The formatter, the linter, and `output.postGenerate` only run with `allowExec`. Throws when
 * any plugin reports an error.
 */
export async function generate({
  configs,
  only = 0,
  hooks,
  signal,
  allowExec,
  fileRefs,
  fetch,
  codeIndex,
}: {
  configs: Array<Config>
  only?: number
  hooks?: Hookable<KubbHooks>
  signal?: AbortSignal
  allowExec: boolean
  fileRefs?: Array<string>
  /** The `fetch` the adapter reads URLs with. Unset, it uses the global `fetch`. */
  fetch?: typeof globalThis.fetch
  /** Also build the {@link CodeIndex}. Off by default, so a generation that does not send it does no extra work. */
  codeIndex?: boolean
}): Promise<SourceFiles & { input: InputNode | null; codeIndex?: CodeIndex }> {
  const config = configs[only]!
  const output = allowExec ? config.output : { ...config.output, format: false as const, lint: false as const, postGenerate: [] }
  // A formatter, a linter, or a post-generate command can move code after Kubb printed it.
  const rewritten = Boolean(output.format || output.lint || output.postGenerate?.length)
  const buildHooks = hooks ?? new Hookable<KubbHooks>()
  const indexer = codeIndex
    ? createCodeIndexer({ hooks: buildHooks, placeDeclarations: !rewritten, relativePath: (root, filePath) => relativeStoragePath({ root, filePath }) })
    : undefined
  // With `only`, exactly one result is yielded.
  const result = (
    await Array.fromAsync(Kubb.generate(configs.with(only, { ...config, output }), { hooks: buildHooks, signal, fileRefs, fetch, only })).finally(() =>
      indexer?.close(),
    )
  )[0]!
  if (result.error) throw result.error
  if (!result.success) throw generationFailure(result.diagnostics)

  // The instance's config carries the defaults, such as the fs storage a config loaded by the CLI leaves unset.
  const { storage, root } = result.kubb.config
  return {
    storage,
    root,
    paths: new Set(result.files.map((file) => relativeStoragePath({ root, filePath: file.path }))),
    input: result.input,
    ...(indexer && {
      codeIndex: indexer.build({
        input: result.input,
        inputFile: await readInputSource({ input: config.input, root }).then((file) => file && { ...file, adapter: result.kubb.config.adapter }),
      }),
    }),
  }
}

/**
 * The text of an input file inside the project, to place pointers in it. `undefined` for any other input, such as a URL,
 * git, inline or object input: the index then has no input positions.
 */
async function readInputSource({ input, root }: { input: Config['input']; root: string }): Promise<{ text: string; path: string } | undefined> {
  if (typeof input !== 'string' || getInputKind(input) !== 'file') return undefined
  const filePath = resolve(root, input)
  // Its text goes to Studio, so a symlink inside the project must not lead to a file outside it.
  if (!(await isRealPathInside({ target: filePath, base: root }))) return undefined
  const text = await readFile(filePath, 'utf8').catch(() => undefined)
  return text === undefined ? undefined : { text, path: relativeStoragePath({ root, filePath }) }
}

/**
 * What the output directory holds when the editor connects. `undefined` when `outputPath` is not a real
 * subdirectory of `root` (listing the root would take in every source file) or holds more than `maxFiles`.
 */
export async function listDisk({ root, outputPath, maxFiles }: { root: string; outputPath: string; maxFiles: number }): Promise<SourceFiles | undefined> {
  const outputDir = resolve(root, outputPath)
  if (outputDir === resolve(root) || !isPathInside(outputDir, root)) return undefined

  const storage = fsStorage()
  const keys = await storage.readKeys(outputDir)
  if (keys.length > maxFiles) return undefined

  const paths = keys
    .filter((key) => !key.split('/').includes('node_modules'))
    .map((key) => relative(resolve(root), resolve(outputDir, key)).replaceAll('\\', '/'))
  return { storage, root, paths: new Set(paths) }
}

/**
 * Writes `input` with each ref's `schema` copy left out, so a ref keeps only its `name` and `ref` and the target stays in `input.schemas`.
 *
 * `ast.json.stringify` is not used here on purpose. `readInput` hands the result to Studio over the socket as a plain
 * `InputNode`, and that transport is plain JSON: refs that `ast.json.parse` points back at shared targets would be
 * written out again at every ref there, which is the size blowup this snapshot avoids.
 */
function serializeInput(input: InputNode): string | null {
  try {
    return JSON.stringify(ast.node.transform(input, { schema: (node) => (node.type === 'ref' && node.schema ? { ...node, schema: undefined } : undefined) }))
  } catch {
    // An adapter can return what JSON cannot hold, which must not fail a finished generation.
    return null
  }
}

export type GenerationStoreOptions = {
  storage: Storage
  maxCount: number
  maxMb: number
  /** How long a generation stays readable. Unset, it stays until count or size pushes it out. */
  ttlMs?: number
  now?: () => number
}

// Hashed so a job id from the wire can never point outside the store.
const dirOf = (jobId: string) => `studio/generations/${hashOf(jobId)}/`

/**
 * Keeps recent generations by job id in `storage`, with an index next to them so a store on disk
 * survives a restart. A generation is only ever looked up by its job id, so on a pooled sandbox one
 * tenant never reaches another's output. Initial disk output and generated jobs each get their
 * own `maxCount` and `maxMb` budget. Each budget always keeps its newest entry.
 *
 * @example
 * ```ts
 * const store = createGenerationStore({ storage: cacheStorage({ root }), maxCount: 8, maxMb: 100 })
 * ```
 */
export class GenerationStore {
  readonly #storage: Storage
  readonly #maxCount: number
  readonly #maxMb: number
  readonly #ttlMs: number | undefined
  readonly #now: () => number
  #index: Array<KeptGeneration> | undefined
  // Index mutations read, drop, and write across awaits, so they run one at a time.
  #indexLock: Promise<unknown> = Promise.resolve()

  constructor({ storage, maxCount, maxMb, ttlMs, now = Date.now }: GenerationStoreOptions) {
    this.#storage = storage
    this.#maxCount = maxCount
    this.#maxMb = maxMb
    this.#ttlMs = ttlMs
    this.#now = now
  }

  // An entry from before `keptAt` existed never expires, so upgrading drops nothing.
  #isLive(generation: KeptGeneration): boolean {
    return this.#ttlMs === undefined || generation.keptAt === undefined || this.#now() - generation.keptAt < this.#ttlMs
  }

  async #load(): Promise<Array<KeptGeneration>> {
    if (this.#index) return this.#index
    const stored = await this.#storage.readItem(INDEX_KEY).catch(() => null)
    try {
      this.#index = stored ? (JSON.parse(stored) as Array<KeptGeneration>) : []
    } catch {
      this.#index = []
    }
    return this.#index
  }

  /**
   * Copies `files` into the store as one set of `jobId`. Above `maxSetMb` only the hashes are kept.
   */
  async keep({ jobId, files, maxSetMb }: { jobId: string; files: SourceFiles; maxSetMb: number }): Promise<KeptSet> {
    const storage = this.#storage
    const maxSetBytes = maxSetMb * MB
    const hashes: Record<string, string> = {}
    let bytes = 0
    await inParallel({
      items: [...files.paths],
      limit: READ_CONCURRENCY,
      run: async (path) => {
        // Output outside the root would land outside the store too.
        if (path.split('/').includes('..')) return
        const content = await files.storage.readItem(resolve(files.root, path))
        if (content === null) return
        hashes[path] = hashOf(content)
        bytes += Buffer.byteLength(content)
        if (bytes <= maxSetBytes) await storage.writeItem(`${dirOf(jobId)}output/${path}`, content)
      },
    })
    if (bytes > maxSetBytes) {
      await storage.empty(`${dirOf(jobId)}output/`)
      return { paths: [], hashes, bytes: 0 }
    }
    return { paths: Object.keys(hashes), hashes, bytes }
  }

  async drop(jobId: string): Promise<void> {
    await this.#storage.empty(dirOf(jobId))
  }

  /**
   * Records `generation` in the index and drops what falls outside its budget. Calls run one after
   * another, so two at once, such as a generation during a reconnect, never lose an index update.
   */
  add(generation: KeptGeneration): Promise<void> {
    return this.#withIndexLock(() => this.#add(generation))
  }

  /** Runs `step` after every index change queued before it, so a read and the write that follows it see no other change in between. */
  #withIndexLock<T>(step: () => Promise<T>): Promise<T> {
    const next = this.#indexLock.catch(() => {}).then(step)
    this.#indexLock = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  async #add(generation: KeptGeneration): Promise<void> {
    const current = await this.#load()
    for (const expired of current.filter((entry) => !this.#isLive(entry))) await this.drop(expired.jobId)
    const live = current.filter((entry) => entry.jobId !== generation.jobId && this.#isLive(entry))
    const sharesBudget = (entry: KeptGeneration) => Boolean(entry.initial) === Boolean(generation.initial)
    const entries = live.filter(sharesBudget)
    entries.push({ ...generation, keptAt: this.#now() })
    while (entries.length > 1 && (entries.length > this.#maxCount || totalBytes(entries) > this.#maxMb * MB)) {
      await this.drop(entries.shift()!.jobId)
    }
    this.#index = [...live.filter((entry) => !sharesBudget(entry)), ...entries]
    await this.#storage.writeItem(INDEX_KEY, JSON.stringify(this.#index))
  }

  /**
   * Captures initial disk output, reusing a retained ID when its hashes and readable paths match.
   * A temporary candidate is discarded on reuse, so reconnects do not consume retention slots.
   */
  async keepInitial(files: SourceFiles): Promise<KeptGeneration> {
    const jobId = randomUUID()
    const output = await this.keep({ jobId, files, maxSetMb: this.#maxMb })
    const hashes = Object.entries(output.hashes)
    // The lookup and the add run as one locked step, so a queued add cannot evict the match in between.
    return this.#withIndexLock(async () => {
      const previous = (await this.#load()).findLast(
        (entry) =>
          entry.initial &&
          this.#isLive(entry) &&
          entry.output.paths.length === output.paths.length &&
          Object.keys(entry.output.hashes).length === hashes.length &&
          hashes.every(([path, hash]) => entry.output.hashes[path] === hash),
      )
      if (previous) {
        await this.drop(jobId)
        await this.#add(previous)
        return previous
      }
      const generation = { jobId, output, initial: true }
      await this.#add(generation)
      return generation
    })
  }

  /**
   * Keeps the `InputNode` of `jobId` and returns its size in bytes, or 0 when it keeps none. A ref schema loses
   * the copy of its target, which `input.schemas` holds: with it, a large spec outgrows what `JSON.stringify` can return.
   */
  async keepInput({ jobId, input, maxSetMb }: { jobId: string; input: InputNode | null; maxSetMb: number }): Promise<number> {
    if (!input) return 0
    const json = serializeInput(input)
    if (json === null) return 0
    const bytes = Buffer.byteLength(json)
    if (bytes > maxSetMb * MB) return 0
    await this.#storage.writeItem(`${dirOf(jobId)}input.json`, json)
    return bytes
  }

  /**
   * The input `keepInput` kept for `jobId`, or `undefined` when there is none.
   */
  async readInput(jobId: string): Promise<InputNode | undefined> {
    const stored = await this.#storage.readItem(`${dirOf(jobId)}input.json`)
    return stored === null ? undefined : (JSON.parse(stored) as InputNode)
  }

  async get(jobId: string): Promise<KeptGeneration | undefined> {
    return (await this.#load()).find((generation) => generation.jobId === jobId && this.#isLive(generation))
  }

  /**
   * Reads the requested paths the set holds, skipping any it does not, one page of lines when `limit` is given.
   */
  async read({
    generation,
    paths,
    cursor = 0,
    limit,
  }: {
    generation: KeptGeneration
    paths: Array<string>
    cursor?: number
    limit?: number
  }): Promise<ReadFilesResult> {
    const storage = this.#storage
    const kept = new Set(generation.output.paths)
    const files: Record<string, string> = {}
    const pages: Record<string, FilePage> = {}
    await inParallel({
      items: paths.filter((path) => kept.has(path)),
      limit: READ_CONCURRENCY,
      run: async (path) => {
        const content = await storage.readItem(`${dirOf(generation.jobId)}output/${path}`)
        if (content === null) return
        if (limit === undefined) {
          files[path] = content
          return
        }
        const lines = content.split(/\r\n|\r|\n/)
        const end = Math.min(cursor + limit, lines.length)
        files[path] = lines.slice(cursor, end).join('\n')
        pages[path] = { nextCursor: end < lines.length ? end : null, totalLines: lines.length }
      },
    })
    return limit === undefined ? { files } : { files, pages }
  }
}

export function createGenerationStore(options: GenerationStoreOptions): GenerationStore {
  return new GenerationStore(options)
}
