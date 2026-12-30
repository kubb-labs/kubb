import { hash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inParallel, isPathInside, matchesStored, read, readIfExists } from '@internals/utils'
import { type Config, createLockfile, hasOutputPasses, type Hookable, type KubbHooks, type Lockfile } from '@kubb/core'
import type { FileChange } from './summary/result.ts'

type Lines = Iterable<string | number>

function splitLines(text: string): Array<string> {
  return text ? text.split('\n') : []
}

// An index loop over UTF-16 code units: this runs over every line of the old output on each clean run, and `for…of`
// with `codePointAt` takes about twice as long. Both sides of a diff are hashed in the same run, so code units suffice.
function hashLine(line: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < line.length; i++) hash = Math.imul(hash ^ line.charCodeAt(i), 0x01000193)
  return hash
}

function hashLines(text: string): Int32Array {
  return Int32Array.from(splitLines(text), hashLine)
}

/** The lines `after` adds and deletes, counted as a multiset: cheap, and close enough for a summary. A moved line counts as neither. */
function countLineChanges({ before, after }: { before: Lines; after: Lines }): Pick<FileChange, 'additions' | 'deletions'> {
  const remaining = new Map<string | number, number>()
  for (const line of before) remaining.set(line, (remaining.get(line) ?? 0) + 1)
  const additions = [...after].filter((line) => {
    const count = remaining.get(line) ?? 0
    if (count === 0) return true
    remaining.set(line, count - 1)
    return false
  }).length
  const deletions = [...remaining.values()].reduce((sum, count) => sum + count, 0)
  return { additions, deletions }
}

/**
 * Reads the output before generation, so cleaning cannot erase the diff baseline. It holds every file's text, so only
 * a dry run and a run with output passes use it.
 */
export async function readOutputFiles(outputPath: string): Promise<Map<string, string>> {
  const entries = await readdir(outputPath, { recursive: true, withFileTypes: true }).catch(() => [])
  const files = new Map<string, string>()
  await inParallel({
    items: entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)),
    limit: 50,
    run: async (filePath) => {
      const source = await read(filePath).catch(() => null)
      if (source !== null) files.set(filePath, source)
    },
  })
  return files
}

/** Hashes of a file `output.clean` deleted, enough to tell whether its regenerated copy changed and by how many lines. */
export type FileFingerprint = {
  length: number
  digest: string
  lines: Int32Array
  deletedLines: number
}

export function fingerprintFile(text: string): FileFingerprint {
  const body = text.trimEnd()
  const trimmed = body.trimStart()
  // A deleted file also counts the blank lines above its first line, which trimming drops.
  const leading = body.slice(0, body.length - trimmed.length).split('\n').length - 1
  const lines = hashLines(trimmed)

  return { length: trimmed.length, digest: hash('sha1', trimmed), lines, deletedLines: body ? lines.length + leading : 0 }
}

/** Fingerprints every file under the output folder right before `output.clean` empties it, one file at a time. */
export async function readOutputFingerprints(outputPath: string): Promise<Map<string, FileFingerprint>> {
  const entries = await readdir(outputPath, { recursive: true, withFileTypes: true }).catch(() => [])
  const fingerprints = new Map<string, FileFingerprint>()
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const filePath = join(entry.parentPath, entry.name)
    try {
      // Synchronous on purpose: one read at a time is several times faster here than a pool of `fs.promises` reads.
      fingerprints.set(filePath, fingerprintFile(readFileSync(filePath, 'utf8')))
    } catch {
      /* unreadable, so it cannot be compared */
    }
  }
  return fingerprints
}

/** An unchanged file: `'lockfile'` when only `kubb-lock.json` matched it, `undefined` when the text is the same. */
export type Unchanged = 'lockfile' | undefined

/**
 * How one generated file differs from its copy before generation. `previous` is the stored text, the
 * {@link FileFingerprint} of a file `output.clean` deleted, or `null` for a new file.
 */
export function diffFile({
  path,
  next,
  previous,
  lockfile,
}: {
  path: string
  next: string
  previous: string | FileFingerprint | null
  lockfile?: Pick<Lockfile, 'matches'>
}): FileChange | Unchanged {
  if (previous === null) return { path, status: 'added', additions: splitLines(next.trimEnd()).length, deletions: 0 }
  if (typeof previous !== 'string') {
    const trimmed = next.trim()
    if (trimmed.length === previous.length && hash('sha1', trimmed) === previous.digest) return undefined
    return { path, status: 'modified', ...countLineChanges({ before: previous.lines, after: hashLines(trimmed) }) }
  }
  if (matchesStored({ stored: previous, source: next })) return undefined
  if (lockfile?.matches({ key: path, source: next, disk: previous })) return 'lockfile'
  return { path, status: 'modified', ...countLineChanges({ before: splitLines(previous.trim()), after: splitLines(next.trim()) }) }
}

/** The totals the summary prints, and how many unchanged files only `kubb-lock.json` recognized. */
export type ChangeTally = {
  /** The changed files, in the order they were counted. */
  files: Array<FileChange>
  added: number
  modified: number
  deleted: number
  additions: number
  deletions: number
  unchanged: number
  fromLockfile: number
}

function tallyChange({ tally, change }: { tally: ChangeTally; change: FileChange | Unchanged }): void {
  if (change === undefined || change === 'lockfile') {
    tally.unchanged++
    if (change === 'lockfile') tally.fromLockfile++
    return
  }
  tally[change.status]++
  tally.additions += change.additions
  tally.deletions += change.deletions
  tally.files.push(change)
}

function createChangeTally(): ChangeTally {
  return { files: [], added: 0, modified: 0, deleted: 0, additions: 0, deletions: 0, unchanged: 0, fromLockfile: 0 }
}

/** The totals of a comparison with the output on disk. */
export function tallyChanges({ files, unchanged, fromLockfile }: Pick<ChangeTally, 'files' | 'unchanged' | 'fromLockfile'>): ChangeTally {
  const tally = { ...createChangeTally(), unchanged, fromLockfile }
  for (const change of files) tallyChange({ tally, change })
  return tally
}

/**
 * Compares each generated file in `paths` with its copy from before generation, 50 at a time. Shared by `--dry-run`
 * and `--check`.
 */
export async function forEachChangedFile({
  paths,
  readAfter,
  readBefore,
  lockfile,
  onChange,
}: {
  paths: ReadonlySet<string>
  readAfter: (path: string) => Promise<string | null>
  readBefore: (path: string) => Promise<string | null>
  lockfile?: Pick<Lockfile, 'matches'>
  onChange: (changed: { change: FileChange; index: number }) => void
}): Promise<{ unchanged: number; fromLockfile: number }> {
  const counts = { unchanged: 0, fromLockfile: 0 }
  await inParallel({
    items: [...paths],
    limit: 50,
    run: async (filePath, index) => {
      const [after, before] = await Promise.all([readAfter(filePath), readBefore(filePath)])
      if (after === null) return
      const change = diffFile({ path: filePath, next: after, previous: before, lockfile })
      if (change === undefined || change === 'lockfile') {
        counts.unchanged++
        if (change === 'lockfile') counts.fromLockfile++
        return
      }
      onChange({ change, index })
    },
  })
  return counts
}

/**
 * Reads a generated file once its run ended: from the `texts` Kubb printed when the run wrote nothing
 * (`output.write: false`), else from the disk, where a formatter may have rewritten it.
 */
export function outputReader(texts?: ReadonlyMap<string, string>): (filePath: string) => Promise<string | null> {
  if (!texts) return (filePath) => readIfExists(filePath)

  return async (filePath) => texts.get(filePath) ?? null
}

/** Compares generated output with the files captured before generation, and with `clean` the files it would delete. */
export async function diffOutput({
  readAfter,
  paths,
  clean,
  lockfile,
  previousFiles,
}: {
  readAfter: (filePath: string) => Promise<string | null>
  paths: ReadonlySet<string>
  clean: boolean
  lockfile?: Pick<Lockfile, 'matches'>
  previousFiles: ReadonlyMap<string, string>
}): Promise<{ files: Array<FileChange>; unchanged: number; fromLockfile: number }> {
  const changes: Array<FileChange> = []
  const { unchanged, fromLockfile } = await forEachChangedFile({
    paths,
    readAfter,
    readBefore: async (filePath) => previousFiles.get(filePath) ?? null,
    lockfile,
    onChange: ({ change, index }) => {
      changes[index] = change
    },
  })
  const files = changes.filter(Boolean)
  if (clean) {
    for (const [filePath, source] of previousFiles) {
      if (!paths.has(filePath)) files.push({ path: filePath, status: 'deleted', additions: 0, deletions: splitLines(source.trimEnd()).length })
    }
  }

  return { files, unchanged, fromLockfile }
}

type LiveChanges = {
  tally: ChangeTally
  // The files `output.clean` is about to delete, the only trace of them once the folder is emptied.
  fingerprints: Map<string, FileFingerprint>
  processed: Set<string>
}

type TrackedRun = {
  config: Config
  outputPath: string
  paths: Set<string>
  // The printed text of each file, only for a run that writes nothing.
  texts?: Map<string, string>
  // Read-back runs only: the whole output as it was before generation.
  previous?: Map<string, string>
  reading?: Promise<Map<string, string>>
  // A run without output passes counts each file as it is written, against the stored text the write already read.
  live?: LiveChanges
  totals?: Promise<ChangeTally | undefined>
}

async function countLiveRun({ live, paths }: { live: LiveChanges; paths: Set<string> }): Promise<ChangeTally> {
  const { tally, fingerprints, processed } = live
  for (const [filePath, fingerprint] of fingerprints) {
    if (!paths.has(filePath)) tallyChange({ tally, change: { path: filePath, status: 'deleted', additions: 0, deletions: fingerprint.deletedLines } })
  }
  // A blank file left whatever was on disk in place, so a file that is there counts as unchanged.
  for (const filePath of paths.difference(processed)) {
    if ((await readIfExists(filePath)) !== null) tally.unchanged++
  }
  return tally
}

/** What a generation wrote, as {@link FileChangeTracker} hands it over when the generation ends. */
export type TrackedGeneration = {
  paths: ReadonlySet<string>
  /** The printed text of each file by its path, only for a run that writes nothing (`output.write: false`). */
  texts?: ReadonlyMap<string, string>
  /** The run's totals, or undefined when it was not counted. */
  count: () => Promise<ChangeTally | undefined>
}

export type FileChangeTrackerOptions = {
  hooks: Hookable<KubbHooks>
  /** Whether to count a generation's changes. A run that counts nothing still reports its paths. */
  enabled: boolean
  /** A dry run writes nothing, so it compares through the lockfile on disk. */
  dryRun?: boolean
  /** Set to `false` to count the changes of a dry run without `kubb-lock.json`. */
  lockfile?: boolean
}

/**
 * Counts what each generation changes in its output, from the hooks core waits for. A run counts each file as it is
 * written. A dry run, or a run with output passes that rewrite files after the write, reads the output back at the end
 * instead. Call `take()` once the generation ended. The next generation waits until this one is counted.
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
    hooks.hook('kubb:plugins:start', ({ config }) => this.#start(config))
    hooks.hook('kubb:plugins:done', ({ config, files }) => this.#readBaseline({ config, paths: files.map((file) => file.path) }))
    hooks.hook('kubb:file:processed', ({ file, source, stored = null }) => this.#countWrite({ path: file.path, source, stored }))
  }

  /** What the generation of `config` wrote, or undefined when it failed before its plugins ended. */
  take(config: Config): TrackedGeneration | undefined {
    const run = this.#runs.get(config)
    this.#runs.delete(config)

    return run && { paths: run.paths, texts: run.texts, count: () => this.#count(run) }
  }

  async #start(config: Config): Promise<TrackedRun> {
    // This generation can write over the files of the one before it. A failed count is for whoever asks for the totals.
    if (this.#current) await this.#count(this.#current).catch(() => {})
    const outputPath = resolve(config.root, config.output.path)
    const tracked = this.#enabled && (this.#dryRun || config.output.write !== false)
    // Output passes rewrite stored files and a dry run compares through the lockfile, so both read the output back.
    const live =
      tracked && !this.#dryRun && !hasOutputPasses(config) ? { tally: createChangeTally(), fingerprints: new Map(), processed: new Set<string>() } : undefined
    const run: TrackedRun = {
      config,
      outputPath,
      paths: new Set(),
      texts: config.output.write === false ? new Map() : undefined,
      live,
      // Read while the plugins generate. `kubb:plugins:done` waits for it, so cleaning cannot erase the baseline first.
      reading: tracked && !live ? readOutputFiles(outputPath) : undefined,
    }
    this.#runs.set(config, run)
    this.#current = run

    return run
  }

  // The last moment the old files exist: `output.clean` empties the folder right after this hook, and then the files are written.
  async #readBaseline({ config, paths }: { config: Config; paths: ReadonlyArray<string> }): Promise<void> {
    // A build without an input starts no plugins hook.
    const run = this.#runs.get(config) ?? (await this.#start(config))
    run.paths = new Set(paths)
    if (run.live && config.output.clean) run.live.fingerprints = await readOutputFingerprints(run.outputPath)
    if (!run.reading) return

    const previous = await run.reading
    for (const path of paths) {
      if (previous.has(path) || isPathInside(run.outputPath, path)) continue
      const source = await readFile(path, 'utf8').catch(() => null)
      if (source !== null) previous.set(path, source)
    }
    run.previous = previous
  }

  #countWrite({ path, source, stored }: { path: string; source: string; stored: string | null }): void {
    const { live, texts } = this.#current ?? {}
    texts?.set(path, source)
    // The write trims the source and skips a blank one, which leaves the file as it was.
    const next = source.trim()
    if (!live || !next) return
    live.processed.add(path)
    tallyChange({ tally: live.tally, change: diffFile({ path, next, previous: stored ?? live.fingerprints.get(path) ?? null }) })
  }

  #count(run: TrackedRun): Promise<ChangeTally | undefined> {
    return (run.totals ??= this.#compare(run))
  }

  async #compare({ config, live, paths, texts, previous }: TrackedRun): Promise<ChangeTally | undefined> {
    if (live) return countLiveRun({ live, paths })
    if (!previous) return undefined
    // A dry run opens no lockfile of its own, so the one that describes the files on disk is read here.
    const lockfileOnDisk = this.#dryRun && this.#lockfile ? await createLockfile({ root: config.root }) : undefined
    const diff = await diffOutput({
      readAfter: outputReader(texts),
      paths,
      clean: Boolean(config.output.clean),
      lockfile: lockfileOnDisk,
      previousFiles: previous,
    })
    return tallyChanges(diff)
  }
}

export function createFileChangeTracker(options: FileChangeTrackerOptions): FileChangeTracker {
  return new FileChangeTracker(options)
}
