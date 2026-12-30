import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inParallel, listAllFiles, matchesStored, readIfExists, relativeStoragePath, toPosixPath } from '@internals/utils'
import { type Config, createLockfile, hasOutputPasses, type Hookable, type KubbHooks, type Lockfile } from '@kubb/core'
import { hashOf } from './generation.ts'
import type { ChangedFile, FileChange } from './summary/result.ts'

function splitLines(text: string): Array<string> {
  return text ? text.split('\n') : []
}

/** The lines `after` adds and deletes, counted as a multiset: cheap, and close enough for a summary. A moved line counts as neither. */
function countLineChanges({ before, after }: { before: string; after: string }): Pick<FileChange, 'additions' | 'deletions'> {
  const remaining = new Map<string, number>()
  for (const line of splitLines(before.trim())) remaining.set(line, (remaining.get(line) ?? 0) + 1)
  const additions = splitLines(after.trim()).filter((line) => {
    const count = remaining.get(line) ?? 0
    if (count === 0) return true
    remaining.set(line, count - 1)
    return false
  }).length
  const deletions = [...remaining.values()].reduce((sum, count) => sum + count, 0)
  return { additions, deletions }
}

/**
 * What a run changed in its output, or would change.
 */
export type OutputChanges<TFile extends ChangedFile = ChangedFile> = {
  files: Array<TFile>
  unchanged: number
  /**
   * The unchanged files that only `kubb-lock.json` matched, such as formatted files.
   */
  fromLockfile: number
}

export type DiffWithDiskOptions = {
  root: string
  /**
   * The folder `output.clean` empties. Its files that are not in `paths` count as deleted. Leave it out for a config
   * that does not clean.
   */
  cleanDir?: string
  /**
   * The generated files, absolute or relative to `root`.
   */
  paths: ReadonlySet<string>
  /**
   * Reads the generated text of one of `paths`, or `null` when it has none.
   */
  readGenerated: (path: string) => Promise<string | null> | string | null
  lockfile?: Pick<Lockfile, 'matches'>
}

/**
 * Compares the files a run generated without writing them with the files on disk, and counts the lines that differ.
 * `--check`, `--dry-run`, and a dry run from Kubb Studio report the result. Each file is read and dropped again, so
 * only the changes stay in memory. The `path` of a change is relative to `root`, with forward slashes.
 *
 * @example
 * ```ts
 * const { files, unchanged } = await diffWithDisk({ root, paths, readGenerated: (path) => texts.get(path) ?? null })
 * ```
 */
export async function diffWithDisk({ root, cleanDir, paths, readGenerated, lockfile }: DiffWithDiskOptions): Promise<OutputChanges<FileChange>> {
  const changes: OutputChanges<FileChange> = { files: [], unchanged: 0, fromLockfile: 0 }
  // On Windows some plugins record a path with `/` and others with `\`.
  const toFilePath = (path: string) => resolve(root, toPosixPath(path))
  const toRelative = (filePath: string) => relativeStoragePath({ root, filePath })

  await inParallel({
    items: [...paths],
    limit: 50,
    run: async (path) => {
      const generated = await readGenerated(path)
      if (generated === null) return
      const filePath = toFilePath(path)
      const stored = await readIfExists(filePath)
      if (stored === null) {
        changes.files.push({ path: toRelative(filePath), status: 'added', additions: splitLines(generated.trimEnd()).length, deletions: 0 })
        return
      }
      if (matchesStored({ stored, source: generated })) {
        changes.unchanged++
        return
      }
      if (lockfile?.matches({ key: filePath, source: generated, disk: stored })) {
        changes.unchanged++
        changes.fromLockfile++
        return
      }
      changes.files.push({ path: toRelative(filePath), status: 'modified', ...countLineChanges({ before: stored, after: generated }) })
    },
  })

  if (cleanDir) {
    const generated = new Set([...paths].map(toFilePath))
    for (const name of await listAllFiles(cleanDir)) {
      const filePath = resolve(cleanDir, name)
      if (generated.has(filePath)) continue
      const stored = (await readIfExists(filePath)) ?? ''
      changes.files.push({ path: toRelative(filePath), status: 'deleted', additions: 0, deletions: splitLines(stored.trimEnd()).length })
    }
  }
  changes.files.sort((a, b) => a.path.localeCompare(b.path))

  return changes
}

type TrackedRun = {
  config: Config
  paths: ReadonlySet<string>
  // The printed text of each file, only for a run that writes nothing.
  texts?: Map<string, string>
  // Hashes of the files from before the run and of what the run wrote, by path.
  before: Map<string, string>
  written: Map<string, string>
  changes?: Promise<OutputChanges | undefined>
}

/** Hashes the text without the whitespace around it, which a write leaves out of its comparison too. */
const hashText = (text: string) => hashOf(text.trim())

async function readHash(path: string): Promise<string | undefined> {
  const stored = await readIfExists(path)

  return stored === null ? undefined : hashText(stored)
}

/**
 * Hashes each of `paths` that exists. One synchronous read at a time is several times faster here than a pool of
 * `fs.promises` reads.
 */
function readHashes(paths: Iterable<string>): Map<string, string> {
  const hashes = new Map<string, string>()
  for (const path of paths) {
    try {
      hashes.set(path, hashText(readFileSync(path, 'utf8')))
    } catch {
      /* missing or unreadable, so there is nothing to compare */
    }
  }

  return hashes
}

/** How a file changed, from its hash before and after the run. A side without the file is undefined. */
function toStatus({ previous, next }: { previous?: string; next?: string }): OutputChanges['files'][number]['status'] {
  if (next === undefined) return 'deleted'

  return previous === undefined ? 'added' : 'modified'
}

/** Compares what the run wrote with the hashes from before it. A file that a formatter may have rewritten is read back. */
async function compareWritten({ config, paths, before, written }: TrackedRun): Promise<OutputChanges> {
  const changes: OutputChanges = { files: [], unchanged: 0, fromLockfile: 0 }
  const after = hasOutputPasses(config) ? undefined : written
  for (const path of new Set([...before.keys(), ...paths])) {
    const previous = before.get(path)
    const next = after?.get(path) ?? (await readHash(path))
    if (previous !== next) {
      changes.files.push({ path, status: toStatus({ previous, next }) })
      continue
    }
    if (next !== undefined) changes.unchanged++
  }

  return changes
}

/** What a generation wrote, as {@link FileChangeTracker} hands it over when the generation ends. */
export type TrackedGeneration = {
  paths: ReadonlySet<string>
  /** The printed text of each file by its path, only for a run that writes nothing (`output.write: false`). */
  texts?: ReadonlyMap<string, string>
  /** The files the run changed, or undefined when the tracker did not compare them. */
  changes: () => Promise<OutputChanges | undefined>
}

export type FileChangeTrackerOptions = {
  hooks: Hookable<KubbHooks>
  /** Whether to find what a generation changes. One that is not compared still reports its paths. */
  enabled: boolean
  /** A dry run writes nothing, so it compares with the files on disk, through their lockfile. */
  dryRun?: boolean
  /** Set to `false` to compare a dry run without `kubb-lock.json`. */
  lockfile?: boolean
}

/**
 * Finds what each generation changes in its output, from the hooks core waits for. Call `take()` once the generation
 * ended. The next generation waits until this one is compared.
 */
export class FileChangeTracker {
  readonly #enabled: boolean
  readonly #dryRun: boolean
  readonly #lockfile: boolean
  readonly #runs = new WeakMap<Config, TrackedRun>()
  // Configs generate one at a time, so a file belongs to the last generation started.
  #current: TrackedRun | undefined

  constructor({ hooks, enabled, dryRun = false, lockfile = true }: FileChangeTrackerOptions) {
    this.#enabled = enabled
    this.#dryRun = dryRun
    this.#lockfile = lockfile
    // The last moment the old files exist: `output.clean` empties the folder right after this hook, and then the files are written.
    hooks.hook('kubb:plugins:done', ({ config, files }) => this.#start({ config, paths: new Set(files.map((file) => toPosixPath(file.path))) }))
    hooks.hook('kubb:file:processed', ({ file }) => this.#addWrite({ path: toPosixPath(file.path), text: file.text }))
  }

  /** What the generation of `config` wrote, or undefined when it failed before its plugins ended. */
  take(config: Config): TrackedGeneration | undefined {
    const run = this.#runs.get(config)
    this.#runs.delete(config)

    return run && { paths: run.paths, texts: run.texts, changes: () => this.#compare(run) }
  }

  async #start({ config, paths }: Pick<TrackedRun, 'config' | 'paths'>): Promise<void> {
    // This generation can write over the files of the one before it. A failed comparison is for whoever asks for it.
    if (this.#current) await this.#compare(this.#current).catch(() => {})
    const run: TrackedRun = { config, paths, texts: config.output.write === false ? new Map() : undefined, before: new Map(), written: new Map() }
    this.#runs.set(config, run)
    this.#current = run
    if (!this.#enabled || run.texts) return

    // A plugin can write outside the output folder, such as to `shared.path`, so every file the run writes is read too.
    const outputPath = resolve(config.root, config.output.path)
    const deleted = config.output.clean ? (await listAllFiles(outputPath)).map((name) => toPosixPath(resolve(outputPath, name))) : []
    run.before = readHashes(new Set([...deleted, ...paths]))
  }

  #addWrite({ path, text }: { path: string; text: string }): void {
    const run = this.#current
    if (!run) return
    if (run.texts) {
      run.texts.set(path, text)
      return
    }
    // The write skips a blank text, which leaves the file as it was.
    if (this.#enabled && text.trim()) run.written.set(path, hashText(text))
  }

  #compare(run: TrackedRun): Promise<OutputChanges | undefined> {
    return (run.changes ??= this.#diff(run))
  }

  async #diff(run: TrackedRun): Promise<OutputChanges | undefined> {
    const { config, paths, texts } = run
    if (!this.#enabled) return undefined
    if (!texts) return compareWritten(run)
    if (!this.#dryRun) return undefined

    return diffWithDisk({
      root: config.root,
      cleanDir: config.output.clean ? resolve(config.root, config.output.path) : undefined,
      paths,
      readGenerated: (path) => texts.get(path) ?? null,
      // A dry run opens no lockfile of its own, so the one that describes the files on disk is read here.
      lockfile: this.#lockfile ? await createLockfile({ root: config.root }) : undefined,
    })
  }
}

export function createFileChangeTracker(options: FileChangeTrackerOptions): FileChangeTracker {
  return new FileChangeTracker(options)
}
