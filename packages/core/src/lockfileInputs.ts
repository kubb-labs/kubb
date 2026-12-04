import { hash } from 'node:crypto'
import { access, readFile, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { readIfExists, toPosixPath } from '@internals/utils'
import { version as kubbVersion } from '../package.json'
import { readInstalledPackageDirs } from './installedPackages.ts'
import type { Config } from './types.ts'

/**
 * What a build read, as `kubb-lock.json` records it: one hash, plus the source files to hash again on the next run.
 */
export type LockfileInputs = { hash: string; sources: Array<string> }

/**
 * Line endings are normalized, so a checkout that converts them gets the same hash.
 */
export const digest = (text: string): string => hash('sha256', text.replaceAll('\r\n', '\n'))

function toSerializable(value: unknown): unknown {
  if (typeof value === 'function' || typeof value === 'bigint' || value instanceof RegExp) return String(value)
  if (value instanceof Map || value instanceof Set) return [...value]
  return value
}

/**
 * The config as stable text, with every function as its source. `null` when it cannot be written
 * out, such as a getter that throws. Read before the build: an adapter holds more after it parsed.
 */
export function serializeConfig(config: Config): string | null {
  const seen = new WeakSet<object>()
  try {
    // An adapter keeps the document it parsed, which is the spec and not the config.
    const adapter = config.adapter && { name: config.adapter.name, options: config.adapter.options }
    // `root`, `storage` and `reporters` differ per run and per machine, and say nothing about what is generated.
    const { root: _root, storage: _storage, reporters: _reporters, ...rest } = config
    const text = JSON.stringify({ ...rest, adapter }, (_key, raw: unknown) => {
      const value = toSerializable(raw)
      if (typeof value !== 'object' || value === null) return value
      if (seen.has(value)) return '[circular]'
      seen.add(value)
      return value
    })

    // An absolute path or a CRLF line ending inside the config would give every machine its own hash.
    return text.replaceAll(JSON.stringify(config.root).slice(1, -1), '<root>').replaceAll('\\r\\n', '\\n')
  } catch {
    return null
  }
}

// `from './x'`, `import('../x')`, `import './x'` and `require('./x')`.
const relativeImportRegExp = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"`]\.{1,2}\//

/**
 * Whether a config file imports a module by a relative path. The lockfile hash covers the config, not
 * what it imports, so such a config is never treated as up to date.
 */
export function importsRelativeModule(configText: string): boolean {
  return relativeImportRegExp.test(configText)
}

// A directory with one of these is the root of the workspace or repository, so the walk up stops there.
const workspaceMarkers = ['pnpm-workspace.yaml', '.git']

// What an install rewrites, per package root. While none of them and no `package.json` changes, the installed versions
// are the same, so they are read from the cache.
const installState = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'node_modules/.modules.yaml',
  'node_modules/.package-lock.json',
  'node_modules/.yarn-state.yml',
  'node_modules/.yarn-integrity',
]

type InstalledVersions = { versions: Array<string>; manifests: Array<string>; manifestState: string }

// The text of each installed `package.json`, so a linked workspace package that changes its version ends the entry.
async function readManifestTexts(manifests: Array<string>): Promise<Array<string | null>> {
  return Promise.all(manifests.map((file) => readFile(file, 'utf8').catch(() => null)))
}

function versionIn(text: string | null | undefined): string | undefined {
  try {
    const { version } = JSON.parse(text ?? '') as { version?: unknown }
    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

// The installed versions per walk for the life of the process, keyed by the directories it found, with the state they
// were read in. One entry per walk, so a long watch session does not grow it.
class VersionCache {
  readonly #entries = new Map<string, { state: string; installed: Promise<InstalledVersions> }>()

  async get({ key, state, read }: { key: string; state: string; read: () => Promise<InstalledVersions> }): Promise<Array<string>> {
    const cached = this.#entries.get(key)
    if (cached?.state === state) {
      const installed = await cached.installed
      if (JSON.stringify(await readManifestTexts(installed.manifests)) === installed.manifestState) return installed.versions
    }

    const entry = { state, installed: read() }
    this.#entries.set(key, entry)
    entry.installed.catch(() => {
      if (this.#entries.get(key) === entry) this.#entries.delete(key)
    })
    return (await entry.installed).versions
  }
}

function createVersionCache(): VersionCache {
  return new VersionCache()
}

const versionCache = createVersionCache()

function hasWorkspaces(packageJSON: string): boolean {
  try {
    const parsed: unknown = JSON.parse(packageJSON)
    return typeof parsed === 'object' && parsed !== null && 'workspaces' in parsed
  } catch {
    return false
  }
}

function isPresent(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  )
}

async function isWorkspaceRoot({ dir, packageJSON }: { dir: string; packageJSON: string | null }): Promise<boolean> {
  if (packageJSON !== null && hasWorkspaces(packageJSON)) return true
  // `access`, since `exists` is `false` for a directory such as `.git` under Bun.
  return (await Promise.all(workspaceMarkers.map((marker) => isPresent(join(dir, marker))))).includes(true)
}

// Without a workspace or repository root, the walk goes up to the filesystem root.
async function findPackageRoots(root: string): Promise<Array<{ dir: string; packageJSON: string }>> {
  const roots: Array<{ dir: string; packageJSON: string }> = []
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const packageJSON = await readFile(join(dir, 'package.json'), 'utf8').catch(() => null)
    if (packageJSON !== null) roots.push({ dir, packageJSON })
    if ((await isWorkspaceRoot({ dir, packageJSON })) || dir === dirname(dir)) break
  }
  return roots
}

// The `mtime` and size of each install state file of `dir`, so a cache entry ends when an install changes one.
async function readInstallState(dir: string): Promise<Array<string | null>> {
  return Promise.all(
    installState.map((file) =>
      stat(join(dir, file)).then(
        ({ mtimeMs, size }) => `${mtimeMs}:${size}`,
        () => null,
      ),
    ),
  )
}

/**
 * The installed version of every package the project depends on, read from each `package.json` from
 * `root` up to the workspace root, so a workspace root counts too, and a stray `package.json` above it does not.
 * `null` when there is none to read. Cached per process until a `package.json`, an installed one, or an install changes.
 */
async function readPackageVersions(root: string): Promise<Array<string> | null> {
  const roots = await findPackageRoots(root)
  if (!roots.length) return null

  const key = JSON.stringify(roots.map(({ dir }) => dir))
  const state = JSON.stringify(await Promise.all(roots.map(async ({ packageJSON, dir }) => [packageJSON, ...(await readInstallState(dir))])))
  return versionCache.get({
    key,
    state,
    read: async () => {
      const installed = (await Promise.all(roots.map(({ dir }) => readInstalledPackageDirs({ root: dir })))).flat()
      const manifests = [...new Set(installed.flatMap(({ dir }) => (dir ? [join(dir, 'package.json')] : [])))].sort()
      const texts = await readManifestTexts(manifests)
      // Versions come from the same read as the cached state, so a manifest edited in between cannot pin an old version.
      const textOf = new Map(manifests.map((file, index) => [file, texts[index]]))
      const versions = [
        ...new Set(installed.map(({ package: name, dir }) => `${name}@${dir ? versionIn(textOf.get(join(dir, 'package.json'))) : undefined}`)),
      ].sort()
      return { versions, manifests, manifestState: JSON.stringify(texts) }
    },
  })
}

// `null` when the file cannot be read, or changed after `since`.
async function readSource({ file, since }: { file: string; since?: number }): Promise<string | null> {
  try {
    if (since !== undefined && (await stat(file)).mtimeMs > since) return null

    return await readIfExists(file)
  } catch {
    return null
  }
}

/**
 * Hashes everything a build reads: `configText`, the versions of Kubb and of the project's
 * dependencies, and each source file. `null` when that cannot be told: a source that is not a
 * readable local file, such as a URL, one that changed after `since`, or no `package.json`.
 */
export async function hashInputs({
  root,
  configText,
  sources,
  since,
}: {
  root: string
  configText: string
  sources: Array<string>
  /**
   * When the build started, in milliseconds. A source saved later is not what the build read.
   */
  since?: number
}): Promise<LockfileInputs | null> {
  const files = [...new Set(sources.map((source) => resolve(root, source)))].sort()
  const [packages, ...contents] = await Promise.all([readPackageVersions(root), ...files.map((file) => readSource({ file, since }))])
  if (!packages || contents.includes(null)) return null

  const paths = files.map((file) => toPosixPath(relative(root, file)))
  const digests = contents.map((content) => digest(content!))

  return { hash: hash('sha256', JSON.stringify([kubbVersion, packages, configText, paths, digests])), sources: paths }
}
