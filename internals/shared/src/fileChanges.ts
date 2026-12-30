import { resolve } from 'node:path'
import { listAllFiles, readIfExists, toPosixPath } from '@internals/utils'
import { type Config, hasOutputPasses, type Hookable, type KubbHooks } from '@kubb/core'
import { hashOf } from './generation.ts'
import type { ChangedFile } from './summary/result.ts'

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

  return stored === null ? undefined : hashText(stored)
}

/** How a file changed, from its hash before and after the run. A side without the file is undefined. */
function toStatus({ previous, next }: { previous?: string; next?: string }): ChangedFile['status'] {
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
 * Finds what each generation changes in its output, from the hooks core waits for. Call `changesOf()` once the
 * generation ended. The next generation waits until this one is compared.
 */
export class FileChangeTracker {
  readonly #runs = new WeakMap<Config, TrackedRun>()
  // Configs generate one at a time, so a file belongs to the last generation started.
  #current: TrackedRun | undefined

  constructor(hooks: Hookable<KubbHooks>) {
    // The last moment the old files exist: `output.clean` empties the folder right after this hook, and then the files are written.
    hooks.hook('kubb:plugins:done', ({ config, files }) => this.#start({ config, paths: new Set(files.map((file) => toPosixPath(file.path))) }))
    hooks.hook('kubb:file:processed', ({ file, source, stored = null }) => this.#addWrite({ path: toPosixPath(file.path), source, stored }))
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
    if (!config.output.clean) return

    // Cleaning can empty `shared.path` as well, so the files about to be written are read wherever they are.
    const outputPath = resolve(config.root, config.output.path)
    const old = (await listAllFiles(outputPath)).map((name) => toPosixPath(resolve(outputPath, name)))
    for (const path of new Set([...old, ...paths])) {
      const stored = await readIfExists(path)
      if (stored !== null) run.before.set(path, hashText(stored))
    }
  }

  #addWrite({ path, source, stored }: { path: string; source: string; stored: string | null }): void {
    const run = this.#current
    if (!run) return
    if (stored !== null) run.before.set(path, hashText(stored))
    // The write skips a blank source, which leaves the file as it was.
    if (source.trim()) run.written.set(path, hashText(source))
  }

  #compare(run: TrackedRun): Promise<OutputChanges> {
    return (run.changes ??= compareWritten(run))
  }
}

export function createFileChangeTracker(hooks: Hookable<KubbHooks>): FileChangeTracker {
  return new FileChangeTracker(hooks)
}
