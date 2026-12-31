import { existsSync, type FSWatcher, realpathSync, statSync, watch } from 'node:fs'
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

/**
 * How often, in milliseconds, a watched file is checked for what `fs.watch` cannot report: a folder
 * that was removed, created, or replaced, and a symlink that points somewhere else.
 */
const WATCHER_POLL_MS = 1_000

/** Something that watches until it is closed. */
type Watch = { close: () => void }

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
  let debounceTimer: ReturnType<typeof setTimeout> | undefined

  const onChange = (file: string): void => {
    log.info(formatChange({ target: relative(process.cwd(), file), removed: !existsSync(file) }))
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined
      void cb(path)
    }, WATCHER_DEBOUNCE_MS)
  }

  // An unhandled `error` event would end the process, for instance when a watched folder is removed.
  const onError = (error: Error): void => log.error(`Watcher failed: ${error.message}`)

  const watchers: Array<Watch> = []
  for (const target of path) {
    try {
      watchers.push(isDirectory(target) ? watchDirectory(target, onChange).on('error', onError) : watchFile(target, onChange, onError))
    } catch (error) {
      // A path that cannot be watched must not stop the others.
      log.error(`Cannot watch ${relative(process.cwd(), target)}: ${error instanceof Error ? error.message : String(error)}`)
    }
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
 *
 * A symlink gets a second watch on the folder of the file it points at, where the edits happen.
 * That watch moves when the symlink, or a symlinked folder on the way to it, points somewhere else.
 */
function watchFile(file: string, onChange: (file: string) => void, onError: (error: Error) => void): Watch {
  const changed = (): void => onChange(file)
  let target: string | undefined
  let targetWatch: Watch | undefined

  /** Watches the file that `file` points at now. Returns whether that file is another one than before. */
  const follow = (): boolean => {
    const next = symlinkTarget(file)
    if (next === target) return false

    targetWatch?.close()
    target = next
    targetWatch = target ? watchInFolder(target, changed, onError) : undefined

    return true
  }

  follow()
  const linkWatch = watchInFolder(
    file,
    () => {
      follow()
      changed()
    },
    onError,
  )
  const poll = setInterval(() => {
    if (follow()) changed()
  }, WATCHER_POLL_MS)

  return {
    close() {
      clearInterval(poll)
      linkWatch.close()
      targetWatch?.close()
    },
  }
}

/**
 * Watches `file` through its folder, and watches that folder again whenever it is removed, created,
 * or replaced, including when the folder does not exist at the start. `fs.watch` stays on the old
 * folder in those cases, so a poll compares the folder with the one being watched.
 */
function watchInFolder(file: string, onChange: () => void, onError: (error: Error) => void): Watch {
  const folder = dirname(file)
  const name = basename(file)
  let watcher: FSWatcher | undefined
  let watched: string | undefined
  let present = existsSync(file)

  const watchFolder = (): void => {
    watcher?.close()
    watched = folderIdentity(folder)
    watcher = watched
      ? watch(folder, (event, filename) => {
          if (filename === name) {
            present = existsSync(file)
            onChange()
          }
          // Linux reports the removal of the watched folder itself as a rename of its own name.
          else if (event === 'rename' && filename === basename(folder)) refresh(true)
        }).on('error', onError)
      : undefined
  }
  const refresh = (replaced = false): void => {
    if (!replaced && folderIdentity(folder) === watched) return
    watchFolder()
    // The file came or went together with its folder, which the old watch could not report.
    const now = existsSync(file)
    if (now || present) onChange()
    present = now
  }

  watchFolder()
  const poll = setInterval(refresh, WATCHER_POLL_MS)

  return {
    close() {
      clearInterval(poll)
      watcher?.close()
    },
  }
}

/** Tells one folder from another at the same path, or `undefined` when there is no folder. */
function folderIdentity(folder: string): string | undefined {
  const stats = statSync(folder, { throwIfNoEntry: false })

  return stats?.isDirectory() ? `${stats.ino}:${stats.birthtimeMs}` : undefined
}

/** The file that `file` points at through symlinks, or `undefined` when it is missing or reached without one. */
function symlinkTarget(file: string): string | undefined {
  try {
    const target = realpathSync(file)

    return target === join(realpathSync(dirname(file)), basename(file)) ? undefined : target
  } catch (_error) {
    return undefined
  }
}
