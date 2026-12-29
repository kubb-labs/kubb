import { hash } from 'node:crypto'
import { access, readFile, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { FORMATTER_PREFERENCE, LINTER_PREFERENCE, readIfExists, toPosixPath } from '@internals/utils'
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
    // `root` differs per machine, and says nothing about what is generated.
    const { root: _root, ...rest } = config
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

// The npm package of each tool `output.format` and `output.lint` can run. `bun` is not an installed package.
const toolPackages: Record<string, string> = { prettier: 'prettier', biome: '@biomejs/biome', oxfmt: 'oxfmt', eslint: 'eslint', oxlint: 'oxlint' }

/**
 * The packages of the formatter and linter `output` runs over the generated files. `'auto'` counts each tool it can pick.
 *
 * @example
 * `outputToolPackages({ format: 'biome', lint: false }) // ['@biomejs/biome']`
 */
export function outputToolPackages({ format, lint }: Pick<Config['output'], 'format' | 'lint'>): Array<string> {
  const tools = [...(format === 'auto' ? FORMATTER_PREFERENCE : [format]), ...(lint === 'auto' ? LINTER_PREFERENCE : [lint])]

  return [...new Set(tools.flatMap((tool) => (tool && Object.hasOwn(toolPackages, tool) ? [toolPackages[tool]!] : [])))]
}

const isKubbPackage = (name: string): boolean => name === 'kubb' || name.startsWith('@kubb/')

// `generates` marks a package that takes part in generating: Kubb itself, or an extension of it.
type InstalledVersion = { name: string; id: string; generates: boolean }

type InstalledVersions = { versions: Array<InstalledVersion>; manifests: Array<string>; manifestState: string }

// The text of each installed `package.json`, so a linked workspace package that changes its version ends the entry.
async function readManifestTexts(manifests: Array<string>): Promise<Array<string | null>> {
  return Promise.all(manifests.map((file) => readFile(file, 'utf8').catch(() => null)))
}

// The version in the text of a `package.json`, and whether the package depends on Kubb: then it is a plugin or an
// adapter, whatever its name.
function readManifest(text: string | null | undefined): { version?: string; dependsOnKubb: boolean } {
  try {
    const { version, dependencies, peerDependencies, optionalDependencies } = JSON.parse(text ?? '') as Record<string, unknown>
    const dependsOnKubb = [dependencies, peerDependencies, optionalDependencies].some(
      (record) => typeof record === 'object' && record !== null && Object.keys(record).some(isKubbPackage),
    )
    return { version: typeof version === 'string' ? version : undefined, dependsOnKubb }
  } catch {
    return { dependsOnKubb: false }
  }
}

// The installed versions per walk for the life of the process, keyed by the directories it found, with the state they
// were read in. One entry per walk, so a long watch session does not grow it.
class VersionCache {
  readonly #entries = new Map<string, { state: string; installed: Promise<InstalledVersions> }>()

  async get({ key, state, read }: { key: string; state: string; read: () => Promise<InstalledVersions> }): Promise<Array<InstalledVersion>> {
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
 * The installed version of each dependency that can change the generated files: Kubb, the packages that depend on it
 * or ship a `kubb-extension.json`, and `tools`. Any other dependency is left out, so updating it changes no hash.
 * Read from each `package.json` from `root` up to the workspace root, so a workspace root counts too, and a stray
 * `package.json` above it does not. `null` when there is none to read. Cached per process until a `package.json`,
 * an installed one, or an install changes.
 */
async function readPackageVersions({ root, tools }: { root: string; tools: Array<string> }): Promise<Array<string> | null> {
  const roots = await findPackageRoots(root)
  if (!roots.length) return null

  const key = JSON.stringify(roots.map(({ dir }) => dir))
  const state = JSON.stringify(await Promise.all(roots.map(async ({ packageJSON, dir }) => [packageJSON, ...(await readInstallState(dir))])))
  const versions = await versionCache.get({
    key,
    state,
    read: async () => {
      const installed = (await Promise.all(roots.map(({ dir }) => readInstalledPackageDirs({ root: dir })))).flat()
      const manifests = [...new Set(installed.flatMap(({ dir }) => (dir ? [join(dir, 'package.json')] : [])))].sort()
      const texts = await readManifestTexts(manifests)
      // Versions come from the same read as the cached state, so a manifest edited in between cannot pin an old version.
      const textOf = new Map(manifests.map((file, index) => [file, texts[index]]))
      const versions = installed.map(({ package: name, dir, manifest }): InstalledVersion => {
        const { version, dependsOnKubb } = readManifest(dir ? textOf.get(join(dir, 'package.json')) : undefined)
        return { name, id: `${name}@${version}`, generates: isKubbPackage(name) || Boolean(manifest) || dependsOnKubb }
      })
      return { versions, manifests, manifestState: JSON.stringify(texts) }
    },
  })

  return [...new Set(versions.filter(({ name, generates }) => generates || tools.includes(name)).map(({ id }) => id))].sort()
}

// `null` when the file cannot be read, or changed after `since`.
async function readSource({ file, since }: { file: string; since?: number }): Promise<string | null> {
  try {
    // `since` has no fraction of a millisecond, so a file saved just before it would look newer.
    if (since !== undefined && Math.floor((await stat(file)).mtimeMs) > since) return null

    return await readIfExists(file)
  } catch {
    return null
  }
}

/**
 * Hashes everything a build reads: `configText`, the versions of Kubb, of its extensions and of
 * `tools`, and each source file. `null` when that cannot be told: a source that is not a
 * readable local file, such as a URL, one that changed after `since`, or no `package.json`.
 */
export async function hashInputs({
  root,
  configText,
  sources,
  tools = [],
  since,
}: {
  root: string
  configText: string
  sources: Array<string>
  /**
   * The packages of the formatter and linter that run over the output, from `outputToolPackages`.
   */
  tools?: Array<string>
  /**
   * When the build started, in milliseconds. A source saved later is not what the build read.
   */
  since?: number
}): Promise<LockfileInputs | null> {
  const files = [...new Set(sources.map((source) => resolve(root, source)))].sort()
  const [packages, ...contents] = await Promise.all([readPackageVersions({ root, tools }), ...files.map((file) => readSource({ file, since }))])
  if (!packages || contents.includes(null)) return null

  const paths = files.map((file) => toPosixPath(relative(root, file)))
  const digests = contents.map((content) => digest(content!))

  return { hash: hash('sha256', JSON.stringify([kubbVersion, packages, configText, paths, digests])), sources: paths }
}
