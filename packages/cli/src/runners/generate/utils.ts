import { relative } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import type { Hookable, KubbHooks } from '@kubb/core'

/** Glob pattern for paths the file watcher ignores. */
const WATCHER_IGNORED_PATHS = '**/{.git,node_modules}/**' as const

/**
 * Quiet window in milliseconds that collapses a burst of watcher events (an editor save emits several) into one rebuild.
 * It outlasts chokidar's 100 ms atomic-save window, which holds back the event of a write-then-rename save.
 */
const WATCHER_DEBOUNCE_MS = 250

/** `14:02:11  petStore.yaml changed`, the line a watcher prints when its input changes. */
function formatChange({ target, removed = false, now = new Date() }: { target: string; removed?: boolean; now?: Date }): string {
  return `${styleText('dim', now.toTimeString().slice(0, 8))}  ${styleText('bold', target)} ${removed ? 'removed' : 'changed'}`
}

export type WatcherLog = {
  info: (message: string) => void
  error: (message: string) => void
}

/**
 * Starts a file watcher on the given paths and calls `cb` on any change.
 * Ignores `.git` and `node_modules` directories. Event bursts (an editor save emits several)
 * are debounced into one call. `cb` must never reject: its result is not awaited, so the caller
 * serializes and reports its own builds. Resolves to a function that stops watching. The caller
 * owns `SIGINT` and `SIGTERM`, so it can end the run and report before the process exits.
 */
export async function startWatcher(
  path: Array<string>,
  cb: (path: Array<string>) => Promise<void>,
  log: WatcherLog = { info: console.log, error: console.log },
): Promise<() => Promise<void>> {
  const { watch } = await import('chokidar')
  // `ignoreInitial` skips the `add` events chokidar fires for existing files at startup, which
  // would otherwise rebuild right after the initial run.
  const watcher = watch(path, { ignorePermissionErrors: true, ignored: WATCHER_IGNORED_PATHS, ignoreInitial: true })

  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  watcher.on('all', (type, file) => {
    log.info(formatChange({ target: relative(process.cwd(), file), removed: type === 'unlink' }))
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void cb(path)
    }, WATCHER_DEBOUNCE_MS)
  })

  return async () => {
    if (debounceTimer) clearTimeout(debounceTimer)
    await watcher.close()
  }
}

/**
 * What one build produced: the schema and operation names the plugins generated.
 */
export type BuildSnapshot = {
  schemas: Set<string>
  operations: Set<string>
}

function createSnapshot(): BuildSnapshot {
  return { schemas: new Set(), operations: new Set() }
}

/**
 * Collects a {@link BuildSnapshot} from the hooks while a build runs. `take` hands back the finished
 * build's snapshot and starts the next one.
 */
class BuildTracker {
  #current = createSnapshot()

  constructor(hooks: Hookable<KubbHooks>) {
    hooks.hook('kubb:generate:schema', (node) => {
      if (node.name) this.#current.schemas.add(node.name)
    })
    hooks.hook('kubb:generate:operation', (node) => {
      this.#current.operations.add(node.operationId)
    })
  }

  take(): BuildSnapshot {
    const snapshot = this.#current
    this.#current = createSnapshot()
    return snapshot
  }
}

export type { BuildTracker }

export function createBuildTracker(hooks: Hookable<KubbHooks>): BuildTracker {
  return new BuildTracker(hooks)
}

export type NameChange = { added: number; removed: number }

/**
 * How a rebuild differs from the build before it: the spec's added and removed schemas and operations.
 */
export type BuildDiff = {
  schemas: NameChange
  operations: NameChange
}

function diffNames(previous: Set<string>, next: Set<string>): NameChange {
  return { added: [...next].filter((name) => !previous.has(name)).length, removed: [...previous].filter((name) => !next.has(name)).length }
}

/**
 * Compares two {@link BuildSnapshot}s by name.
 */
export function diffBuilds(previous: BuildSnapshot, next: BuildSnapshot): BuildDiff {
  return {
    schemas: diffNames(previous.schemas, next.schemas),
    operations: diffNames(previous.operations, next.operations),
  }
}
