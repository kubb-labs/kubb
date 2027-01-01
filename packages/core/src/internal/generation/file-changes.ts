import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { listAllFiles, readIfExists, toPosixPath } from '@internals/utils'
import { hasOutputPasses } from '../../output/run-output-passes.ts'
import type { Config, Run } from '../../index.ts'
import type { ChangedFile } from './generation-result.ts'

/**
 * The content fingerprint Studio compares builds by: the SHA-256, as 64 hex characters. Runner generations and CI
 * uploads must agree on it.
 */
export const hashOf = (content: string): string => hash('sha256', content)

/**
 * What a run changed in its output.
 */
export type OutputChanges = {
  files: Array<ChangedFile>
  unchanged: number
}

type TrackedRun = {
  config: Config
  paths: ReadonlySet<string>
  // Hashes of the files from before the run and of what the run wrote, by path.
  before: Map<string, string>
  written: Map<string, string>
  changes?: Promise<OutputChanges>
}

/** Hashes the text without the whitespace around it, which a write leaves out of its comparison too. */
const hashText = (text: string) => hashOf(text.trim())

async function readHash(path: string): Promise<string | undefined> {
  const stored = await readIfExists(path)

  return stored === undefined ? undefined : hashText(stored)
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
function toStatus({ previous, next }: { previous?: string | undefined; next?: string | undefined }): ChangedFile['status'] {
  if (next === undefined) return 'deleted'

  return previous === undefined ? 'added' : 'modified'
}

/** Compares what the run wrote with the hashes from before it. A file that a formatter may have rewritten is read back. */
async function compareWritten({ config, paths, before, written }: TrackedRun): Promise<OutputChanges> {
  const changes: OutputChanges = { files: [], unchanged: 0 }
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

/**
 * Finds what each generation changes in its output, from the listeners core waits for. Call `watch(run)` on
 * each run before it builds, and `changesOf()` once the
 * generation ended. The next generation waits until this one is compared.
 */
export class FileChangeTracker {
  readonly #runs = new WeakMap<Config, TrackedRun>()
  // Configs generate one at a time, so a file belongs to the last generation started.
  #current: TrackedRun | undefined

  /** Follows the generations of `run`. */
  watch(run: Run): void {
    // The last moment the old files exist: `output.clean` empties the folder right after this, and then the files are written.
    run.on('kubb:plugins:done', ({ config, files }) => this.#start({ config, paths: new Set(files.map((file) => toPosixPath(file.path))) }))
    run.on('kubb:file:processed', ({ file }) => this.#addWrite({ path: toPosixPath(file.path), text: file.text }))
  }

  /** What the generation of `config` changed, or undefined when it wrote nothing or failed before its plugins ended. */
  async changesOf(config: Config): Promise<OutputChanges | undefined> {
    const run = this.#runs.get(config)

    return run && this.#compare(run)
  }

  async #start({ config, paths }: Pick<TrackedRun, 'config' | 'paths'>): Promise<void> {
    // This generation can write over the files of the one before it. A failed comparison is for whoever asks for it.
    if (this.#current) await this.#compare(this.#current).catch(() => {})
    this.#current = undefined
    if (config.output.write === false) return

    const run: TrackedRun = { config, paths, before: new Map(), written: new Map() }
    this.#runs.set(config, run)
    this.#current = run

    // A plugin can write outside the output folder, such as to `shared.path`, so every file the run writes is read too.
    const outputPath = resolve(config.root, config.output.path)
    const deleted = config.output.clean ? (await listAllFiles(outputPath)).map((name) => toPosixPath(resolve(outputPath, name))) : []
    run.before = readHashes(new Set([...deleted, ...paths]))
  }

  #addWrite({ path, text }: { path: string; text: string }): void {
    // The write skips a blank text, which leaves the file as it was.
    if (text.trim()) this.#current?.written.set(path, hashText(text))
  }

  #compare(run: TrackedRun): Promise<OutputChanges> {
    return (run.changes ??= compareWritten(run))
  }
}
