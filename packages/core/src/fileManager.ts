import { hash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { inParallel, isPathInside, matchesStored, nextTurn, readIfExists, relativeStoragePath, toError, write } from '@internals/utils'
import { ast, type CodeNode, type FileNode } from '@kubb/ast'
import * as typescript from './typescript/index.ts'
import { Diagnostics } from './diagnostics.ts'
import type { Lockfile } from './lockfile.ts'
import type { Hookable } from './hookable.ts'
import type { Run } from './run.ts'
import type { Config, GeneratedFile, KubbFileProcessingUpdate, KubbHooks } from './types.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'

function outputRoots(config: Config): Array<string> {
  const sharedDir = getSharedDir(config)
  return sharedDir ? [getOutputDir(config), sharedDir] : [getOutputDir(config)]
}

/** Files kept in flight at once, writing the output and reading it back for the lockfile. */
export const FILE_CONCURRENCY = 50

export type ParseOptions = {
  /**
   * The extension written on relative specifiers, per file extension. See `output.extension`.
   */
  extension?: typescript.ImportExtension
}

export type WriteOptions = ParseOptions & {
  /**
   * Set to `false` to print every file without touching the disk. Each returned file then carries its `text`. See `output.write`.
   *
   * @default true
   */
  write?: boolean
  signal?: AbortSignal
  /**
   * Consulted before each write so a file the output passes already normalized is recognized as
   * unchanged. Omitted when no formatter, linter, or `postGenerate` step is configured.
   */
  lockfile?: Pick<Lockfile, 'matches' | 'add'>
  /**
   * Directories `output.clean` emptied right before this write. Files under them cannot exist yet, so they
   * are written without reading the previous value back.
   */
  cleaned?: Array<string>
  /**
   * The absolute `shared.path` with a digest of what every config of this run wrote under it, keyed by file path.
   */
  shared?: { path: string; written: Map<string, string> }
  /**
   * Receives `kubb:files:processing:start`, `:update` (in input order, as files finish) and `:end` for the write. `config` fills the update rows.
   */
  hooks?: Hookable<KubbHooks>
  config?: Config
  /**
   * Receives the files step as events. `config` names the root their paths are relative to.
   */
  run?: Run
}

function joinSources(file: FileNode): string {
  return file.sources
    .map((source) => ast.node.getText(source.nodes as Array<CodeNode>))
    .filter(Boolean)
    .join('\n\n')
}

/**
 * Reads a `copy` file. A TypeScript template prints with its imports rewritten, any other file verbatim with `banner`/`footer`.
 */
async function parseCopy(file: FileNode, { extension }: ParseOptions): Promise<string> {
  const content = await readFile(file.copy as string, 'utf8').catch((err) => {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      message: `Could not copy file into output: ${file.copy}`,
      help: 'Check that the file a plugin copies into the output exists and is readable.',
      cause: toError(err),
    })
  })

  const printer = typescript.createFilePrinter({ extension })
  if (printer.isPrintable(file)) {
    return printer.copy(file, content)
  }

  return [file.banner, content, file.footer]
    .filter((segment): segment is string => Boolean(segment))
    .map((segment) => segment.trimEnd())
    .join('\n')
}

function mergeFile<TMeta extends object = object>(a: FileNode<TMeta>, b: FileNode<TMeta>): FileNode<TMeta> {
  return {
    ...a,
    // Incoming file (b) takes precedence for banner/footer so a barrel file (whose
    // banner/footer the barrel plugin resolves last) wins over a plugin-generated
    // file at the same path.
    banner: b.banner,
    footer: b.footer,
    // A verbatim-copy file cannot be merged with rendered content; the incoming `copy` wins.
    copy: b.copy ?? a.copy,
    inline: b.inline ?? a.inline,
    sources: [...a.sources, ...b.sources],
    imports: [...a.imports, ...b.imports],
    exports: [...a.exports, ...b.exports],
  }
}

// A barrel in any language: `index.ts`, `index.js`, `index.mts`, `index.py`, …
const INDEX_PATH = /(?:^|[\\/])index\.[^\\/]+$/

function isIndexPath(path: string): boolean {
  return INDEX_PATH.test(path)
}

// Sort order: shortest path first. Within a length bucket, `index.<ext>` barrels last.
function compareFiles(a: FileNode, b: FileNode): number {
  return a.path.length - b.path.length || Number(isIndexPath(a.path)) - Number(isIndexPath(b.path))
}

type StoreOptions = Pick<WriteOptions, 'lockfile' | 'signal' | 'cleaned'> & { file: FileNode; source: string }

type StoredFile = { file: GeneratedFile; written: boolean; stored: string | null }

/**
 * Writes `source` to `file.path` unless the file already holds it, either verbatim or, per the
 * lockfile, as what the output passes make of it. `written` is `false` when skipped, and `stored`
 * is what the file held before the write.
 */
async function writeChanged({ lockfile, file, source, signal, cleaned }: StoreOptions): Promise<StoredFile> {
  const stored = cleaned?.some((dir) => isPathInside(file.path, dir)) ? null : await readIfExists(file.path)
  // Every generated file goes into the lockfile, also one this run leaves as it is.
  lockfile?.add({ key: file.path, source })
  // Asked for every stored file, so the lockfile knows when every file is already up to date.
  if (stored !== null && (lockfile?.matches({ key: file.path, source, disk: stored }) || matchesStored({ stored, source }))) {
    return { file, written: false, stored }
  }
  signal?.throwIfAborted()
  await write(file.path, source, { stored })
  return { file, written: true, stored }
}

/**
 * Stands in for {@link writeChanged} when `output.write` is `false`: touches no file, and the
 * returned file carries `source` as its `text`.
 */
async function keepText({ file, source }: StoreOptions): Promise<StoredFile> {
  return { file: { ...file, text: source }, written: true, stored: null }
}

// The first three paths, for a warning that would otherwise list every file.
function firstPaths(paths: Array<string>): string {
  return `${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ', ...' : ''}`
}

/** Reports finished files in input order: each finished file flushes the run of finished files ahead of it as one update. */
function createProgress({
  files,
  config,
  hooks,
  run,
}: Required<Pick<WriteOptions, 'config' | 'hooks'>> & Pick<WriteOptions, 'run'> & { files: Array<FileNode> }): (index: number) => Promise<void> {
  const finished: Array<boolean> = []
  let flushed = 0
  return async (index) => {
    finished[index] = true
    // Rows leave `source` out: buffering it would hold every generated file in memory.
    const updates: Array<KubbFileProcessingUpdate> = []
    while (finished[flushed]) {
      flushed++
      updates.push({ file: files[flushed - 1]!, processed: flushed, total: files.length, percentage: (flushed / files.length) * 100, config })
    }
    if (!updates.length) return
    await hooks.callHook('kubb:files:processing:update', { files: updates })
    const items = updates.map(({ file }) => relativeStoragePath({ root: config.root, filePath: file.path }))
    run?.emit({ type: 'kubb:step:progress', data: { step: 'files', completed: flushed, total: files.length, items } })
    // Printing in memory never waits for I/O, so a socket only sends the batch once the event loop gets a turn.
    await nextTurn()
  }
}

/** Links each source without a pointer to the node its file was generated from. */
function withPointer(files: ReadonlyArray<FileNode>, pointer: string | undefined): ReadonlyArray<FileNode> {
  if (!pointer) return files
  return files.map((file) => ({ ...file, sources: file.sources.map((source) => (source.pointer ? source : { ...source, pointer })) }))
}

/**
 * In-memory file store for generated files, and the writer that prints them to disk. Files
 * sharing a `path` are merged (sources/imports/exports concatenated). The `files` getter is
 * sorted by path length (a barrel such as `index.ts` or `index.js` last within a bucket).
 *
 * @example
 * ```ts
 * const manager = new FileManager()
 * manager.upsert(myFile)
 * manager.files // sorted view
 * await manager.write(manager.files, { hooks })
 * ```
 */
export class FileManager {
  readonly #cache = new Map<string, FileNode>()
  // Paths whose cached entry is a raw merge that `createFile` has not normalized yet. Generator
  // results land here so a plugin writing every schema into one file (`output.mode: 'file'`)
  // normalizes that file once, not once per schema over everything merged so far.
  readonly #pending = new Set<string>()
  // Cached sorted view, rebuilt lazily on the next `files` read. Nulled (not mutated) on every
  // write so callers holding a prior reference keep their snapshot, `dispose()` included.
  #sorted: Array<FileNode> | null = null
  // Files `#defer` built with `mergeFile`, which only `#cache` references, so they are safe to extend.
  readonly #merges = new WeakSet<FileNode>()

  add(...files: Array<FileNode>): Array<FileNode> {
    return this.#store(files, false)
  }

  upsert(...files: Array<FileNode>): Array<FileNode> {
    return this.#store(files, true)
  }

  /** Stores the files a template returned. Falsy is a no-op. */
  dispatch({
    result,
    pointer,
  }: {
    result: FileNode | Array<FileNode> | undefined | null
    /**
     * Pointer of the node the result was generated from, set on each source that carries none.
     */
    pointer?: string
  }): void {
    if (!result) return

    this.#defer(withPointer(Array.isArray(result) ? result : [result], pointer))
  }

  /** Upserts without normalizing: the raw merge waits in `#pending` until the file is read. */
  #defer(files: ReadonlyArray<FileNode>): void {
    for (const file of files) {
      this.#pending.add(file.path)
      const existing = this.#cache.get(file.path)
      if (!existing) {
        this.#cache.set(file.path, file)
        continue
      }
      if (!this.#merges.has(existing)) {
        const merged = mergeFile(existing, file)
        this.#merges.add(merged)
        this.#cache.set(file.path, merged)
        continue
      }
      existing.banner = file.banner
      existing.footer = file.footer
      existing.copy = file.copy ?? existing.copy
      existing.inline = file.inline ?? existing.inline
      existing.sources.push(...file.sources)
      existing.imports.push(...file.imports)
      existing.exports.push(...file.exports)
    }
    if (files.length > 0) this.#sorted = null
  }

  /** Normalizes the pending raw merges, so every entry in `#cache` is a `createFile` result. */
  #flush(): void {
    for (const path of this.#pending) {
      this.#cache.set(path, ast.factory.createFile(this.#cache.get(path)!))
    }
    this.#pending.clear()
  }

  #store(files: ReadonlyArray<FileNode>, mergeExisting: boolean): Array<FileNode> {
    this.#flush()
    // Same-path files in one batch always merge; an existing file only on upsert.
    const batch = new Set<string>()
    const resolved = files.map((file) => {
      const existing = this.#cache.get(file.path)
      const merged = ast.factory.createFile(existing && (mergeExisting || batch.has(file.path)) ? mergeFile(existing, file) : file)
      this.#cache.set(merged.path, merged)
      batch.add(merged.path)
      return merged
    })
    if (resolved.length > 0) this.#sorted = null
    return resolved
  }

  get(path: string): FileNode | undefined {
    this.#flush()
    return this.#cache.get(path)
  }

  /**
   * Removes the files at `paths`, so they are neither listed nor written.
   */
  delete(...paths: Array<string>): void {
    for (const path of paths) {
      this.#cache.delete(path)
      this.#pending.delete(path)
    }
    if (paths.length > 0) this.#sorted = null
  }

  /**
   * Releases all stored files. Called by the core after `kubb:build:end`.
   */
  dispose(): void {
    this.#cache.clear()
    this.#pending.clear()
    this.#sorted = null
  }

  /**
   * All stored files in stable sort order (shortest path first, barrel files
   * last within a length bucket). Returns a cached view, do not mutate.
   */
  get files(): Array<FileNode> {
    this.#flush()
    return (this.#sorted ??= [...this.#cache.values()].sort(compareFiles))
  }

  /**
   * Converts a file's AST sources (or its `copy` source) into the final on-disk string.
   */
  async parse(file: FileNode, options: ParseOptions = {}): Promise<string> {
    if (file.copy) {
      return parseCopy(file, options)
    }

    const printer = typescript.createFilePrinter(options)
    if (!printer.isPrintable(file)) {
      return joinSources(file)
    }

    return printer.print(file)
  }

  /**
   * Parses and writes every file through a bounded pool of workers. A small spec runs all its files
   * at once; a spec with thousands of files keeps at most {@link FILE_CONCURRENCY} parsed sources in
   * memory rather than holding every source, while still overlapping each file's write with the
   * next file's parse. Files finish in whatever order they parse, so each finished file flushes the
   * run of finished files ahead of it as one `kubb:files:processing:update`, keeping rows in input order.
   * Each parsed source goes out once on `kubb:file:processed`, next to what the file held before the write.
   *
   * A file that already holds its source is skipped, so a rebuild that generates identical output
   * writes nothing and leaves every mtime where it was. `kubb:files:processing:end` lists the
   * skipped paths as `unchanged`.
   *
   * With `write: false` nothing touches the disk, and each returned file carries its printed source as `text`.
   */
  async write(
    files: Array<FileNode>,
    { write: writesToDisk, extension, lockfile, signal, hooks, run, config, cleaned, shared }: WriteOptions,
  ): Promise<Array<GeneratedFile>> {
    if (files.length === 0) return []

    await hooks?.callHook('kubb:files:processing:start', { files })
    run?.emit({ type: 'kubb:step:start', data: { step: 'files', total: files.length } })
    const unchanged: Array<string> = []
    // Shared files this build generates differently from the config that wrote them first.
    const mismatched: Array<string> = []
    const progress = hooks && config ? createProgress({ files, config, hooks, run }) : undefined
    const roots = config ? outputRoots(config) : []
    const outside: Array<string> = []
    const generated: Array<GeneratedFile> = [...files]
    const store = writesToDisk === false ? keepText : writeChanged

    await inParallel({
      items: files,
      limit: FILE_CONCURRENCY,
      run: async (file, index) => {
        signal?.throwIfAborted()
        const source = await this.parse(file, { extension: extension ?? config?.output.extension })
        signal?.throwIfAborted()
        if (source) {
          if (shared && isPathInside(file.path, shared.path)) {
            // A digest, so a run does not hold every shared file's source until its last config has built.
            const digest = hash('sha256', source)
            const first = shared.written.get(file.path)
            if (first === undefined) shared.written.set(file.path, digest)
            if (first !== undefined && first !== digest) mismatched.push(file.path)
          }
          if (roots.length > 0 && !roots.some((root) => isPathInside(file.path, root))) outside.push(file.path)
          const { file: storedFile, written, stored } = await store({ lockfile, file, source, signal, cleaned })
          generated[index] = storedFile
          if (!written) unchanged.push(file.path)
          await hooks?.callHook('kubb:file:processed', { file, source, stored })
        }
        await progress?.(index)
      },
    })

    await hooks?.callHook('kubb:files:processing:end', { files, unchanged })
    run?.emit({ type: 'kubb:step:end', data: { step: 'files', total: files.length, unchanged: unchanged.length } })

    // A warning, not a refusal: plugins that write next to the output folder keep working.
    if (outside.length > 0) {
      Diagnostics.report({
        code: Diagnostics.code.outsideOutput,
        severity: 'warning',
        message: `Files written outside output.path and shared.path: ${firstPaths(outside)}.`,
        help: 'Keep every generated path inside `output.path` or `shared.path`.',
        location: { kind: 'config' },
      })
    }

    if (mismatched.length > 0) {
      Diagnostics.report({
        code: Diagnostics.code.sharedFileMismatch,
        severity: 'warning',
        message: `Shared files that differ from what another config wrote: ${firstPaths(mismatched)}.`,
        help: 'The last config to write wins. Give the configs that use the same `shared.path` the same plugin options and banner.',
        location: { kind: 'config' },
      })
    }

    return generated
  }
}
