import { existsSync, type FSWatcher, statSync, watch } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'

/** Directory names the file watcher ignores, at any depth. */
const WATCHER_IGNORED_DIRECTORIES: ReadonlySet<string> = new Set(['.git', 'node_modules'])

/**
 * Quiet window in milliseconds that collapses a burst of watcher events (an editor save emits several) into one rebuild.
 * A write-then-rename save fires events for the temporary file and for the watched one, and the window covers both.
 */
const WATCHER_DEBOUNCE_MS = 250

function isDirectory(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false
}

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
  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  const onChange = (file: string): void => {
    log.info(formatChange({ target: relative(process.cwd(), file), removed: !existsSync(file) }))
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void cb(path)
    }, WATCHER_DEBOUNCE_MS)
  }

  const watchers: Array<FSWatcher> = []
  for (const target of path) {
    try {
      watchers.push(isDirectory(target) ? watchDirectory(target, onChange) : watchFile(target, onChange))
    } catch (error) {
      // A path that cannot be watched, such as a missing folder, must not stop the others.
      log.error(`Cannot watch ${relative(process.cwd(), target)}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  for (const watcher of watchers) {
    // An unhandled `error` event would end the process, for instance when a watched folder is removed.
    watcher.on('error', (error) => log.error(`Watcher failed: ${error.message}`))
  }

  return async () => {
    if (debounceTimer) clearTimeout(debounceTimer)
    for (const watcher of watchers) watcher.close()
  }
}

/** Watches every file under `directory`, at any depth. */
function watchDirectory(directory: string, onChange: (file: string) => void): FSWatcher {
  return watch(directory, { recursive: true }, (_event, filename) => {
    if (!filename || filename.split(sep).some((segment) => WATCHER_IGNORED_DIRECTORIES.has(segment))) return
    onChange(join(directory, filename))
  })
}

/**
 * Watches one file through its folder. A watch on the file itself follows the inode, so it goes
 * silent after an atomic save, which moves a new file over the watched one.
 */
function watchFile(file: string, onChange: (file: string) => void): FSWatcher {
  const name = basename(file)
  return watch(dirname(file), (_event, filename) => {
    if (filename === name) onChange(file)
  })
}
