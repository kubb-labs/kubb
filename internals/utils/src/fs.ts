import { existsSync, readFile, readFileSync, writeFile } from 'node:fs'
import { access, glob as globNode, lstat, mkdir, readdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { runtime } from './runtime.ts'

export { existsSync } from 'node:fs'
export { mkdir, mkdtemp, rm } from 'node:fs/promises'

/**
 * Resolves to `true` when the file or directory at `path` exists.
 * Uses `Bun.file().exists()` when running under Bun, `fs.access` otherwise.
 *
 * @example
 * ```ts
 * if (await exists('./kubb.config.ts')) {
 *   const content = await read('./kubb.config.ts')
 * }
 * ```
 */
export async function exists(path: string): Promise<boolean> {
  if (runtime.isBun) {
    return Bun.file(path).exists()
  }
  return access(path).then(
    () => true,
    () => false,
  )
}

/**
 * Reads the file at `path` as a UTF-8 string.
 * Uses `Bun.file().text()` when running under Bun, `fs.readFile` otherwise.
 *
 * @example
 * ```ts
 * const source = await read('./src/Pet.ts')
 * ```
 */
export async function read(path: string): Promise<string> {
  if (runtime.isBun) {
    return Bun.file(path).text()
  }
  // The callback API skips the `FileHandle` every `fs/promises` call opens.
  return new Promise((resolvePromise, reject) => readFile(path, { encoding: 'utf8' }, (error, data) => (error ? reject(error) : resolvePromise(data))))
}

/**
 * Reads the file at `path` as a UTF-8 string, or `null` when it does not exist or cannot be read.
 * Uses `Bun.file().text()` when running under Bun, `fs.readFileSync` otherwise.
 *
 * @example
 * ```ts
 * const stored = await readIfExists('./src/gen/Pet.ts') // null on a first run
 * ```
 */
export async function readIfExists(path: string): Promise<string | null> {
  if (runtime.isBun) {
    return Bun.file(path)
      .text()
      .catch(() => null)
  }
  // A small read is faster on the main thread than a thread-pool round trip, and `existsSync`
  // answers a missing file without building an error.
  if (!existsSync(path)) return null
  try {
    return readFileSync(path, 'utf8')
  } catch (_error) {
    return null
  }
}

export type WriteOptions = {
  /**
   * Previously read content, or `null` when the file does not exist.
   * Omitting this value reads the file before writing.
   */
  stored?: string | null
  /**
   * When `true`, re-reads the file immediately after writing and throws if the
   * content does not match — useful for catching write failures on unreliable file systems.
   */
  sanity?: boolean
}

/**
 * Whether `stored` already holds `source`, comparing on the trimmed text rather than the exact
 * bytes. Surrounding whitespace is what a formatter adds and what editors strip, and neither is a
 * reason to rewrite the file.
 *
 * Both sides are trimmed, so a storage that keeps bytes verbatim settles on the same answer as one
 * that normalizes what it stores. Trimming only `stored` would leave a source with leading
 * whitespace rewritten on every build, since the stored copy keeps the whitespace the comparison
 * has already dropped.
 */
export function matchesStored({ stored, source }: { stored: string; source: string }): boolean {
  return stored.trim() === source.trim()
}

/**
 * Writes `data` to `path`, trimming surrounding whitespace and ending the file with a single newline
 * the way prettier, biome, and oxfmt all do.
 * Skips the write when the trimmed content is empty, or when the file already holds that content.
 * Creates any missing parent directories automatically.
 * When `sanity` is `true`, re-reads the file after writing and throws if the content does not match.
 *
 * @example
 * ```ts
 * await write('./src/Pet.ts', source)         // writes and returns the trimmed content plus a newline
 * await write('./src/Pet.ts', source)         // null — file unchanged
 * await write('./src/Pet.ts', '  ')           // null — empty content skipped
 * ```
 */
export async function write(path: string, data: string, options: WriteOptions = {}): Promise<string | null> {
  const trimmed = data.trim()
  if (trimmed === '') return null

  const content = `${trimmed}\n`
  const resolved = resolve(path)
  const stored = options.stored === undefined ? await readIfExists(resolved) : options.stored
  if (matchesStored({ stored: stored ?? '', source: trimmed })) return null

  await writeRaw(resolved, content)

  if (options.sanity) {
    const savedData = await read(resolved)
    if (savedData !== content) {
      throw new Error(`Sanity check failed for ${path}\n\nData[${data.length}]:\n${data}\n\nSaved[${savedData.length}]:\n${savedData}\n`)
    }
    return savedData
  }

  return content
}

/**
 * Writes UTF-8 content verbatim, including empty files and surrounding whitespace.
 * Uses Bun.write under Bun and creates missing parent directories under either runtime.
 *
 * @example
 * await writeRaw('./cache/output.ts', '  // keep these bytes\n\n')
 */
export async function writeRaw(path: string, content: string): Promise<void> {
  const resolved = resolve(path)
  if (runtime.isBun) {
    await Bun.write(resolved, content)
    return
  }
  try {
    await new Promise<void>((resolvePromise, reject) =>
      writeFile(resolved, content, { encoding: 'utf-8' }, (error) => (error ? reject(error) : resolvePromise())),
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    await mkdir(dirname(resolved), { recursive: true })
    await new Promise<void>((resolvePromise, reject) =>
      writeFile(resolved, content, { encoding: 'utf-8' }, (error) => (error ? reject(error) : resolvePromise())),
    )
  }
}

/**
 * Lists regular files below `directory` as relative POSIX paths, excluding directories and symlinks. Hidden files,
 * and files in hidden folders, are left out unless `dot` is set.
 * Uses Bun.Glob under Bun because its Node glob compatibility API lacks directory-entry support.
 *
 * @example
 * for await (const path of listFiles('./src')) console.log(path)
 * @example
 * // Takes in `src/gen/.kubb/fetch.ts`
 * for await (const path of listFiles('./src/gen', { dot: true })) console.log(path)
 */
export async function* listFiles(directory: string, { dot = false }: { dot?: boolean } = {}): AsyncGenerator<string> {
  const cwd = resolve(directory)
  if (dot) {
    // Node's glob has no option to match hidden entries, and a recursive readdir does not follow symlinks.
    for (const entry of await readdir(cwd, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) yield toPosixPath(relative(cwd, join(entry.parentPath, entry.name)))
    }
    return
  }
  if (runtime.isBun) {
    yield* new Bun.Glob('**/*').scan({ cwd, dot: false, onlyFiles: true, followSymlinks: false })
    return
  }
  for await (const entry of globNode('**/*', { cwd, withFileTypes: true })) {
    if (entry.isFile()) yield toPosixPath(relative(cwd, join(entry.parentPath, entry.name)))
  }
}

/**
 * Every regular file below `directory` as a relative POSIX path, hidden files included. Empty when the directory does
 * not exist.
 *
 * @example
 * ```ts
 * await listAllFiles('./src/gen') // ['.kubb/fetch.ts', 'pet.ts']
 * ```
 */
export function listAllFiles(directory: string): Promise<Array<string>> {
  return Array.fromAsync(listFiles(directory, { dot: true })).catch(() => [])
}

/**
 * Deletes `directory` and everything in it. The directory is renamed first, which is near instant, so the slow
 * recursive delete of a large folder runs in the background instead of before the next write. Falls back to deleting
 * in place when the rename fails (missing directory, Windows file locks).
 *
 * @example
 * ```ts
 * await emptyDir('./src/gen')
 * ```
 */
export async function emptyDir(directory: string): Promise<void> {
  const dir = resolve(directory)
  const parent = dirname(dir)
  const prefix = `.${basename(dir)}.kubb-old-`
  try {
    await rename(dir, join(parent, `${prefix}${process.pid}-${Date.now()}`))
  } catch {
    await rm(dir, { recursive: true, force: true })
    return
  }
  // Deletes this run's trash plus any a killed or failed earlier run left behind, so a failed
  // delete is retried next run instead of lingering.
  const trash = (await readdir(parent)).filter((name) => name.startsWith(prefix))
  void Promise.all(trash.map((name) => rm(join(parent, name), { recursive: true, force: true }))).catch(() => {})
}

/**
 * Converts a filesystem path to use POSIX (`/`) separators.
 *
 * Most of the codebase compares and composes paths as strings (prefix matching, joining for
 * import specifiers, splitting on `/`). On POSIX `path.resolve` already returns `/`-separated
 * paths, but on Windows it returns `\`-separated paths, which breaks every such comparison.
 *
 * Routing every path that crosses a module boundary through `toPosixPath` keeps the rest of the
 * code platform-agnostic. The conversion runs unconditionally so Windows-specific behavior is
 * exercisable from POSIX CI.
 *
 * @example
 * toPosixPath('C:\\repo\\src\\pet.ts') // 'C:/repo/src/pet.ts'
 */
export function toPosixPath(filePath: string): string {
  return filePath.replaceAll('\\', '/')
}

/**
 * A generated file's path relative to `root`, with forward slashes. Events, Studio generations, and CI builds name files by it.
 */
export function relativeStoragePath({ root, filePath }: { root: string; filePath: string }): string {
  return toPosixPath(isAbsolute(filePath) ? relative(resolve(root), filePath) : filePath)
}

export type RootPatternOptions = {
  root: string
  /**
   * The path functions to read `root` with, such as `path.win32` for a Windows root.
   *
   * @default the functions of this platform
   */
  pathApi?: { parse: typeof parse; sep: string }
}

/**
 * The pattern that finds the project root in a text, or `undefined` for a filesystem root, which would match every
 * separator. The root matches only as a whole path, so `/srv/app` leaves `/srv/application` and `/home/srv/app` alone.
 * A Windows root also matches with forward slashes and in another letter case, as tools print it. The capture group
 * holds the separator after the root, if there is one.
 */
export function createRootPattern({ root, pathApi = { parse, sep } }: RootPatternOptions): RegExp | undefined {
  if (pathApi.parse(root).root === root) return undefined

  const windows = pathApi.sep === '\\'
  const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const source = windows ? escaped.replaceAll('\\\\', '[\\\\/]') : escaped

  // A dot after the root only blocks the match before a name, so the period that ends a sentence does not.
  return new RegExp(`(?<![\\w.-])${source}(?:([\\\\/])|(?![\\w-]|\\.\\w))`, windows ? 'gi' : 'g')
}

/**
 * Resolves to `true` when `path` is `parent` itself or nested inside it. Both sides are resolved
 * to absolute paths first, so relative and `..`-containing inputs compare correctly.
 *
 * It ignores symlinks, so check a path a caller supplied with {@link isRealPathInside}.
 *
 * @example
 * isPathInside('./src/gen', '.')   // true  — nested inside the root
 * isPathInside('.', '.')           // true  — the same directory counts as inside
 * isPathInside('.', './src/gen')   // false — the root is not inside its own output
 * isPathInside('../other', '.')    // false — escapes the root
 */
export function isPathInside(path: string, parent: string): boolean {
  const resolvedPath = resolve(path)
  const resolvedParent = resolve(parent)
  if (resolvedPath === resolvedParent) {
    return true
  }

  const rel = relative(resolvedParent, resolvedPath)

  // A child named `..cache` stays inside; only a `..` segment leaves.
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

// A missing path resolves through its nearest existing parent. `undefined` for a dangling symlink or another error.
async function realPath(target: string): Promise<string | undefined> {
  const missing: Array<string> = []
  for (let current = resolve(target); ; current = dirname(current)) {
    try {
      return join(await realpath(current), ...missing)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
      // `realpath` also reports ENOENT for a symlink whose target is gone, and that link could later point anywhere.
      const isDanglingLink = await lstat(current).then(
        (stats) => stats.isSymbolicLink(),
        () => false,
      )
      if (isDanglingLink) return undefined
      if (dirname(current) === current) return undefined
      missing.unshift(basename(current))
    }
  }
}

/**
 * Like {@link isPathInside}, after resolving symlinks. Fails closed when a path cannot be resolved.
 */
export async function isRealPathInside({ target, base }: { target: string; base: string }): Promise<boolean> {
  const [real, realBase] = await Promise.all([realPath(target), realPath(base)])
  return real !== undefined && realBase !== undefined && isPathInside(real, realBase)
}
