import { hash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { defined, inParallel, isPathInside, matchesStored, nextTurn, readIfExists, relativeStoragePath, toError, write } from '@internals/utils'
import { ast, type FileNode } from '@kubb/ast'
import { createFilePrinter, type ImportExtension } from '../typescript/file-printer.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Run } from '../run/create-run.ts'
import { eventName } from '../run/events.ts'
import type { Config, GeneratedFile } from '../config/config.ts'
import { getOutputDir, getSharedDir } from '../config/output-paths.ts'

function outputRoots(config: Config): Array<string> {
  const sharedDir = getSharedDir(config)
  return sharedDir ? [getOutputDir(config), sharedDir] : [getOutputDir(config)]
}

/** Files kept in flight at once while writing the output. */
const FILE_CONCURRENCY = 50

export type ParseOptions = {
  /**
   * The extension written on relative specifiers, per file extension. See `output.extension`.
   */
  extension?: ImportExtension | undefined
}

export type WriteOptions = ParseOptions & {
  /**
   * Set to `false` to print every file without touching the disk. Each returned file then carries its `text`. See `output.write`.
   *
   * @default true
   */
  write?: boolean | undefined
  signal?: AbortSignal | undefined
  /**
   * Directories `output.clean` emptied right before this write. Files under them cannot exist yet, so they
   * are written without reading the previous value back.
   */
  cleaned?: Array<string> | undefined
  /**
   * The absolute `shared.path` with a digest of what every config of this run wrote under it, keyed by file path.
   */
  shared?: { path: string; written: Map<string, string> } | undefined
  config?: Config | undefined
  /**
   * Receives the files step as events, and each printed file on `kubb:file:processed`. `config` names the root the
   * paths of the events are relative to.
   */
  run?: Run | undefined
}

function joinSources(file: FileNode): string {
  return file.sources
    .map((source) => ast.node.getText(source.nodes ?? []))
    .filter(Boolean)
    .join('\n\n')
}

/**
 * Reads a `copy` file. A TypeScript template prints with its imports rewritten, any other file verbatim with `banner`/`footer`.
 */
async function parseCopy(file: FileNode, { extension }: ParseOptions): Promise<string> {
  const content = await readFile(defined(file.copy, 'the path of a copied file'), 'utf8').catch((err: unknown) => {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      message: `Could not copy file into output: ${file.copy}`,
      help: 'Check that the file a plugin copies into the output exists and is readable.',
      cause: toError(err),
    })
  })

  const printer = createFilePrinter({ extension })
  if (printer.isPrintable(file)) {
    return printer.copy(file, content)
  }

  return [file.banner, content, file.footer]
    .filter((segment): segment is string => Boolean(segment))
    .map((segment) => segment.trimEnd())
    .join('\n')
}

/**
 * Joins the files written to one path, oldest first, into the input of `createFile`. The last file sets the
 * banner and footer, so a barrel (whose banner the barrel plugin resolves last) wins over a generated file.
 * A verbatim-copy file cannot be merged with rendered content, so the last `copy` wins.
 */
function mergeFiles(parts: ReadonlyArray<FileNode>): FileNode {
  const first = defined(parts[0])
  if (parts.length === 1) return first
  const last = defined(parts.at(-1))
  return {
    ...first,
    banner: last.banner,
    footer: last.footer,
    copy: parts.findLast((part) => part.copy !== undefined)?.copy,
    inline: parts.findLast((part) => part.inline !== undefined)?.inline,
    sources: parts.flatMap((part) => part.sources),
    imports: parts.flatMap((part) => part.imports),
    exports: parts.flatMap((part) => part.exports),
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

type StoreOptions = Pick<WriteOptions, 'signal' | 'cleaned'> & { file: FileNode; source: string }

type StoredFile = { file: GeneratedFile; written: boolean }

/**
 * Writes `source` to `file.path` unless the file already holds it. `written` is `false` when skipped.
 */
async function writeChanged({ file, source, signal, cleaned }: StoreOptions): Promise<StoredFile> {
  // A file under a directory that was just emptied cannot exist, so it is not read back.
  const text = cleaned?.some((dir) => isPathInside(file.path, dir)) ? undefined : await readIfExists(file.path)
  if (text !== undefined && matchesStored({ stored: text, source })) return { file, written: false }
  signal?.throwIfAborted()
  await write(file.path, source, { stored: { text } })
  return { file, written: true }
}

/**
 * Stands in for {@link writeChanged} when `output.write` is `false`: touches no file, and the
 * returned file carries `source` as its `text`.
 */
async function keepText({ file, source }: StoreOptions): Promise<StoredFile> {
  return { file: { ...file, text: source }, written: true }
}

// The first three paths, for a warning that would otherwise list every file.
function firstPaths(paths: Array<string>): string {
  return `${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ', ...' : ''}`
}

/** Reports finished files in input order: each finished file flushes the run of finished files ahead of it as one update. */
function createProgress({ files, config, run }: { files: Array<FileNode>; config: Config; run: Run }): (index: number) => Promise<void> {
  const finished: Array<boolean> = []
  let flushed = 0
  return async (index) => {
    finished[index] = true
    const start = flushed
    while (finished[flushed]) flushed++
    if (flushed === start) return
    const items = files.slice(start, flushed).map((file) => relativeStoragePath({ root: config.root, filePath: file.path }))
    run.emit({ type: eventName.stepProgress, data: { step: 'files', completed: flushed, total: files.length, items } })
    // Printing in memory never waits for I/O, so a socket only sends the batch once the event loop gets a turn.
    await nextTurn()
  }
}

/**
 * In-memory file store for generated files, and the writer that prints them to disk. Files
 * sharing a `path` are merged (sources/imports/exports concatenated). The `files` getter is
 * sorted by path length (a barrel such as `index.ts` or `index.js` last within a bucket).
 *
 * @example
 * ```ts
 * const manager = new FileManager()
 * manager.add(myFile)
 * manager.files // sorted view
 * await manager.write(manager.files, { run })
 * ```
 */
export class FileManager {
  // Per path, either the file `createFile` normalized or the parts added since, oldest first. Parts are merged and
  // normalized on the next read, so a plugin writing every schema into one file (`output.mode: 'file'`)
  // normalizes that file once, not once per schema over everything merged so far.
  readonly #entries = new Map<string, FileNode | Array<FileNode>>()
  // Cached sorted view, rebuilt lazily on the next `files` read. Dropped (not mutated) on every
  // write so callers holding a prior reference keep their snapshot, `dispose()` included.
  #sorted: Array<FileNode> | undefined

  /**
   * Adds files to the generation. A file merges into what its `path` already holds.
   */
  add(...files: ReadonlyArray<FileNode>): void {
    for (const file of files) {
      const entry = this.#entries.get(file.path)
      if (Array.isArray(entry)) entry.push(file)
      else this.#entries.set(file.path, entry ? [entry, file] : [file])
    }
    if (files.length > 0) this.#sorted = undefined
  }

  /**
   * Puts each file in place of what its `path` holds. The path keeps its position in `files`. The files come from `createFile`,
   * so they are not normalized again.
   */
  replace(...files: ReadonlyArray<FileNode>): void {
    for (const file of files) this.#entries.set(file.path, file)
    if (files.length > 0) this.#sorted = undefined
  }

  get(path: string): FileNode | undefined {
    const entry = this.#entries.get(path)
    if (!Array.isArray(entry)) return entry
    const file = ast.factory.createFile(mergeFiles(entry))
    this.#entries.set(path, file)
    return file
  }

  /**
   * Removes the files at `paths`, so they are neither listed nor written.
   */
  delete(...paths: Array<string>): void {
    for (const path of paths) this.#entries.delete(path)
    if (paths.length > 0) this.#sorted = undefined
  }

  /**
   * Releases all stored files. Called by the core at the end of a generation.
   */
  dispose(): void {
    this.#entries.clear()
    this.#sorted = undefined
  }

  /**
   * All stored files in stable sort order (shortest path first, barrel files
   * last within a length bucket). Returns a cached view, do not mutate.
   */
  get files(): Array<FileNode> {
    return (this.#sorted ??= Array.from(this.#entries.keys(), (path) => defined(this.get(path))).toSorted(compareFiles))
  }

  /**
   * Converts a file's AST sources (or its `copy` source) into the final on-disk string.
   */
  async parse(file: FileNode, options: ParseOptions = {}): Promise<string> {
    if (file.copy) {
      return parseCopy(file, options)
    }

    const printer = createFilePrinter(options)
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
   * run of finished files ahead of it as one `kubb:step:progress` event, keeping rows in input order.
   * Each parsed source goes out once to the listeners of `kubb:file:processed`, as the `text` of its file.
   *
   * A file that already holds its source is skipped, so a rebuild that generates identical output
   * writes nothing and leaves every mtime where it was. The `kubb:step:done` event counts the
   * skipped files as `unchanged`.
   *
   * With `write: false` nothing touches the disk, and each returned file carries its printed source as `text`.
   */
  async write(files: Array<FileNode>, { write: writesToDisk, extension, signal, run, config, cleaned, shared }: WriteOptions): Promise<Array<GeneratedFile>> {
    if (files.length === 0) return []

    run?.emit({ type: eventName.stepStart, data: { step: 'files', total: files.length } })
    let unchanged = 0
    // Shared files this generation generates differently from the config that wrote them first.
    const mismatched: Array<string> = []
    const progress = run && config ? createProgress({ files, config, run }) : undefined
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
          const { file: storedFile, written } = await store({ file, source, signal, cleaned })
          generated[index] = storedFile
          if (!written) unchanged++
          await run?.notify('kubb:file:processed', { file: { ...file, text: source } })
        }
        await progress?.(index)
      },
    })

    run?.emit({ type: eventName.stepDone, data: { step: 'files', total: files.length, unchanged } })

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
