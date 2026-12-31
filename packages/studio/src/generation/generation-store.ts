import { randomUUID } from 'node:crypto'
import { relative, resolve } from 'node:path'
import process from 'node:process'
import { defined, inParallel, isPathInside, isRecord, listAllFiles, readIfExists, settled } from '@internals/utils'
import { hashOf } from '@kubb/core/internal'
import type { InputNode } from '@kubb/ast'
import type { CacheStorage } from './cache-storage.ts'
import type { SourceFiles } from './generate.ts'
import type { FilePage, ReadFilesResult } from '../protocol.ts'

const READ_CONCURRENCY = 50
const MB = 1024 * 1024
const INDEX_KEY = 'studio/generations.json'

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
  runId: string
  initial?: boolean
  output: KeptSet
  inputBytes?: number
  documentBytes?: number
}

/**
 * The bytes `entries` keep on disk: output, written files, and the kept input and document.
 */
const totalBytes = (entries: Array<KeptGeneration>) =>
  entries.reduce((sum, { output, inputBytes, documentBytes }) => sum + output.bytes + (inputBytes ?? 0) + (documentBytes ?? 0), 0)

function positiveNumber(value: string | undefined): number | undefined {
  const parsed = Number(value)
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

/**
 * How many generations a runner keeps and how large they may get, read from
 * `KUBB_RUNNER_MAX_GENERATIONS` and `KUBB_RUNNER_MAX_GENERATIONS_MB`.
 * An unset or invalid value keeps the default.
 */
export function resolveGenerationLimits(): { maxCount: number; maxMb: number } {
  return {
    maxCount: Math.max(1, Math.floor(positiveNumber(process.env.KUBB_RUNNER_MAX_GENERATIONS) ?? 8)),
    maxMb: positiveNumber(process.env.KUBB_RUNNER_MAX_GENERATIONS_MB) ?? 100,
  }
}

/**
 * What the output directory holds when the editor connects, hidden folders such as `.kubb` included. `undefined` when `outputPath` is not a real
 * subdirectory of `root` (listing the root would take in every source file) or holds more than `maxFiles`.
 */
export async function listDisk({ root, outputPath, maxFiles }: { root: string; outputPath: string; maxFiles: number }): Promise<SourceFiles | undefined> {
  const outputDir = resolve(root, outputPath)
  if (outputDir === resolve(root) || !isPathInside(outputDir, root)) return undefined

  const keys = await listAllFiles(outputDir)
  if (keys.length > maxFiles) return undefined

  const paths = keys
    .filter((key) => !key.split('/').includes('node_modules'))
    .map((key) => relative(resolve(root), resolve(outputDir, key)).replaceAll('\\', '/'))
  return { read: (path) => readIfExists(resolve(root, path)), paths: new Set(paths) }
}

function serializeInput(input: InputNode): string | undefined {
  try {
    return JSON.stringify(input)
  } catch {
    // An adapter can return what JSON cannot hold, which must not fail a finished generation.
    return undefined
  }
}

function serializeDocument(document: object): string | undefined {
  try {
    return JSON.stringify(document)
  } catch {
    // A document with a circular reference must not fail a finished generation.
    return undefined
  }
}

export type GenerationStoreOptions = {
  storage: CacheStorage
  maxCount: number
  maxMb: number
}

// Hashed so a run id from the wire can never point outside the store.
const dirOf = (runId: string) => `studio/generations/${hashOf(runId)}/`

const isByteCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

function isKeptSet(value: unknown): value is KeptSet {
  if (!isRecord(value)) return false
  const { paths, hashes, bytes } = value
  return Array.isArray(paths) && paths.every((path) => typeof path === 'string') && isRecord(hashes) && isByteCount(bytes)
}

/** The entry as a kept generation, or `undefined` when the index holds something else, such as a file cut short. */
function toKeptGeneration(entry: unknown): KeptGeneration | undefined {
  if (!isRecord(entry) || typeof entry.runId !== 'string' || !isKeptSet(entry.output)) return undefined
  const { runId, output, initial, inputBytes, documentBytes } = entry
  return {
    runId,
    output,
    ...(initial === true && { initial }),
    ...(isByteCount(inputBytes) && { inputBytes }),
    ...(isByteCount(documentBytes) && { documentBytes }),
  }
}

/**
 * Reads the stored index. `stale` holds the ids of the entries a runner from before `runId` wrote, and of the entries
 * that name a run without a readable output set: nothing can look them up, so their files are only removed.
 */
function parseIndex(stored: string | undefined): { kept: Array<KeptGeneration>; stale: Array<string> } {
  try {
    const parsed: unknown = stored ? JSON.parse(stored) : []
    const entries: Array<unknown> = Array.isArray(parsed) ? parsed : []

    const kept = entries.flatMap((entry) => toKeptGeneration(entry) ?? [])
    const keptIds = new Set(kept.map((entry) => entry.runId))

    return {
      kept,
      stale: entries.flatMap((entry) => {
        if (!isRecord(entry)) return []
        const id = typeof entry.runId === 'string' ? entry.runId : entry.jobId
        return typeof id === 'string' && !keptIds.has(id) ? [id] : []
      }),
    }
  } catch {
    return { kept: [], stale: [] }
  }
}

/**
 * Keeps recent generations by run id in `storage`, with an index next to them so a store on disk
 * survives a restart. A generation is only ever looked up by its run id. Initial disk output and
 * generated runs each get their own `maxCount` and `maxMb` budget. Each budget always keeps its newest entry.
 *
 * @example
 * ```ts
 * const store = new GenerationStore({ storage: cacheStorage({ root }), maxCount: 8, maxMb: 100 })
 * ```
 */
export class GenerationStore {
  readonly #storage: CacheStorage
  readonly #maxCount: number
  readonly #maxMb: number
  #index: Array<KeptGeneration> | undefined
  // Index mutations read, drop, and write across awaits, so they run one at a time.
  #indexLock: Promise<unknown> = Promise.resolve()

  constructor({ storage, maxCount, maxMb }: GenerationStoreOptions) {
    this.#storage = storage
    this.#maxCount = maxCount
    this.#maxMb = maxMb
  }

  async #load(): Promise<Array<KeptGeneration>> {
    if (this.#index) return this.#index
    const stored = await this.#storage.readItem(INDEX_KEY).catch(() => undefined)
    const { kept, stale } = parseIndex(stored)
    // An add that finished while this read waited wins over the older copy on disk.
    this.#index ??= kept
    await Promise.all(stale.map((id) => this.drop(id)))
    return this.#index
  }

  /**
   * Copies `files` into the store as one set of `runId`. Above `maxSetMb` only the hashes are kept.
   */
  async keep({ runId, files, maxSetMb }: { runId: string; files: SourceFiles; maxSetMb: number }): Promise<KeptSet> {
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
        const content = await files.read(path)
        if (content === undefined) return
        hashes[path] = hashOf(content)
        bytes += Buffer.byteLength(content)
        if (bytes <= maxSetBytes) await storage.writeItem(`${dirOf(runId)}output/${path}`, content)
      },
    })
    if (bytes > maxSetBytes) {
      await storage.empty(`${dirOf(runId)}output/`)
      return { paths: [], hashes, bytes: 0 }
    }
    return { paths: Object.keys(hashes), hashes, bytes }
  }

  async drop(runId: string): Promise<void> {
    await this.#storage.empty(dirOf(runId))
  }

  /**
   * Records `generation` in the index and drops what falls outside its budget. Calls run one after
   * another, so two at once, such as a generation during a reconnect, never lose an index update.
   */
  add(generation: KeptGeneration): Promise<void> {
    return this.#withIndexLock(() => this.#add(generation))
  }

  #withIndexLock<T>(step: () => Promise<T>): Promise<T> {
    const stepAfter = async (previous: Promise<unknown>, run: () => Promise<T>): Promise<T> => {
      await previous
      return run()
    }

    const next = stepAfter(this.#indexLock, step)
    this.#indexLock = settled(next)
    return next
  }

  async #add(generation: KeptGeneration): Promise<void> {
    const current = await this.#load()
    const live = current.filter((entry) => entry.runId !== generation.runId)
    const sharesBudget = (entry: KeptGeneration) => Boolean(entry.initial) === Boolean(generation.initial)
    const entries = live.filter(sharesBudget)
    entries.push(generation)
    while (entries.length > 1 && (entries.length > this.#maxCount || totalBytes(entries) > this.#maxMb * MB)) {
      await this.drop(defined(entries.shift()).runId)
    }
    this.#index = [...live.filter((entry) => !sharesBudget(entry)), ...entries]
    await this.#storage.writeItem(INDEX_KEY, JSON.stringify(this.#index))
  }

  /**
   * Captures initial disk output, reusing a retained ID when its hashes and readable paths match.
   * A temporary candidate is discarded on reuse, so reconnects do not consume retention slots.
   */
  async keepInitial(files: SourceFiles): Promise<KeptGeneration> {
    const runId = randomUUID()
    const output = await this.keep({ runId, files, maxSetMb: this.#maxMb })
    const hashes = Object.entries(output.hashes)
    // The lookup and the add run as one locked step, so a queued add cannot evict the match in between.
    return this.#withIndexLock(async () => {
      const previous = (await this.#load()).findLast(
        (entry) =>
          entry.initial &&
          entry.output.paths.length === output.paths.length &&
          Object.keys(entry.output.hashes).length === hashes.length &&
          hashes.every(([path, hash]) => entry.output.hashes[path] === hash),
      )
      if (previous) {
        await this.drop(runId)
        await this.#add(previous)
        return previous
      }
      const generation = { runId, output, initial: true }
      await this.#add(generation)
      return generation
    })
  }

  /**
   * Keeps the `InputNode` of `runId` and returns its size in bytes, or 0 when it keeps none. A ref schema loses
   * the copy of its target, which `input.schemas` holds: with it, a large spec outgrows what `JSON.stringify` can return.
   */
  async keepInput({ runId, input, maxSetMb }: { runId: string; input: InputNode | undefined; maxSetMb: number }): Promise<number> {
    if (!input) return 0
    const json = serializeInput(input)
    if (json === undefined) return 0
    const bytes = Buffer.byteLength(json)
    if (bytes > maxSetMb * MB) return 0
    await this.#storage.writeItem(`${dirOf(runId)}input.json`, json)
    return bytes
  }

  /**
   * The input `keepInput` kept for `runId`, or `undefined` when there is none.
   */
  async readInput(runId: string): Promise<InputNode | undefined> {
    const stored = await this.#storage.readItem(`${dirOf(runId)}input.json`)
    return stored === undefined ? undefined : (JSON.parse(stored) as InputNode)
  }

  /**
   * Keeps the source document of `runId`, such as the bundled OpenAPI document, and returns its size in bytes. Returns 0
   * and keeps none when there is no document, JSON cannot hold it, or it is larger than `maxSetMb`.
   */
  async keepDocument({ runId, document, maxSetMb }: { runId: string; document: unknown; maxSetMb: number }): Promise<number> {
    if (!document || typeof document !== 'object') return 0
    const json = serializeDocument(document)
    if (json === undefined) return 0
    const bytes = Buffer.byteLength(json)
    if (bytes > maxSetMb * MB) return 0
    await this.#storage.writeItem(`${dirOf(runId)}document.json`, json)
    return bytes
  }

  /**
   * The document `keepDocument` kept for `runId`, or `undefined` when there is none.
   */
  async readDocument(runId: string): Promise<Record<string, unknown> | undefined> {
    const stored = await this.#storage.readItem(`${dirOf(runId)}document.json`)
    if (stored === undefined) return undefined
    const document: unknown = JSON.parse(stored)
    return isRecord(document) ? document : undefined
  }

  async get(runId: string): Promise<KeptGeneration | undefined> {
    return (await this.#load()).find((generation) => generation.runId === runId)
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
    cursor?: number | undefined
    limit?: number | undefined
  }): Promise<ReadFilesResult> {
    const storage = this.#storage
    const kept = new Set(generation.output.paths)
    const files: Record<string, string> = {}
    const pages: Record<string, FilePage> = {}
    await inParallel({
      items: paths.filter((path) => kept.has(path)),
      limit: READ_CONCURRENCY,
      run: async (path) => {
        const content = await storage.readItem(`${dirOf(generation.runId)}output/${path}`)
        if (content === undefined) return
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
