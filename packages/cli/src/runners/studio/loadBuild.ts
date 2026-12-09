import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getErrorMessage } from '@internals/utils'
import { Diagnostics, resolveKubbDir } from '@kubb/core'
import { x } from 'tinyexec'
import { version as cliVersion } from '../../../package.json'

/** What the CLI uses from `@kubb/build`. */
export type BuildModule = Pick<typeof import('@kubb/build'), 'createBuild'>

const PACKAGE_NAME = '@kubb/build'
const INSTALL_TIMEOUT_MS = 5 * 60_000
const OUTPUT_LINES = 20

/** The ESM entry of the `@kubb/build` in the `node_modules` of `dir` itself, or `undefined` when there is none. */
async function entryIn(dir: string): Promise<string | undefined> {
  const packageDir = path.join(dir, 'node_modules', ...PACKAGE_NAME.split('/'))
  const manifestPath = path.join(packageDir, 'package.json')
  if (!existsSync(manifestPath)) return undefined

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { module?: string; exports?: { '.'?: { import?: { default?: string } } } }
  return path.join(packageDir, manifest.exports?.['.']?.import?.default ?? manifest.module ?? 'dist/index.js')
}

/**
 * The ESM entry of the `@kubb/build` in the `node_modules` of `from` or a folder above it, like Node resolves a package,
 * or `undefined` when there is none. `NODE_PATH` and global folders are not searched.
 */
async function resolveFrom(from: string): Promise<string | undefined> {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const entry = await entryIn(dir)
    if (entry) return entry
    if (path.dirname(dir) === dir) return undefined
  }
}

function load(entry: string): Promise<BuildModule> {
  return import(pathToFileURL(entry).href) as Promise<BuildModule>
}

/**
 * Installs `@kubb/build@version` into `dir` with npm. It installs into a folder next to `dir` first and moves it in place
 * at the end, so a run that stops halfway, or two runs at once, never leave a broken install behind.
 */
async function installBuild({ dir, version }: { dir: string; version: string }): Promise<void> {
  const staging = `${dir}.${randomUUID()}`
  try {
    await mkdir(staging, { recursive: true })
    // Without a package.json, npm would install into the first parent folder that has one.
    await writeFile(path.join(staging, 'package.json'), '{ "private": true }\n')
    // No install scripts and no CI key: the tree has no lockfile, so a dependency of a dependency is not pinned.
    const result = await x('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', `${PACKAGE_NAME}@${version}`], {
      nodeOptions: { cwd: staging, env: { KUBB_TOKEN: undefined }, stdio: ['ignore', 'pipe', 'pipe'] },
      timeout: INSTALL_TIMEOUT_MS,
      throwOnError: false,
    })
    if (result.exitCode === undefined) throw new Error(`\`npm install\` timed out after ${INSTALL_TIMEOUT_MS / 60_000} minutes`)
    if (result.exitCode !== 0) {
      const output = `${result.stdout}\n${result.stderr}`.trim().split('\n').slice(-OUTPUT_LINES).join('\n')
      throw new Error(`\`npm install\` failed with exit code ${result.exitCode}${output ? `:\n${output}` : ''}`)
    }

    try {
      await rename(staging, dir)
    } catch (error) {
      // Another run installed it first.
      if (!(await entryIn(dir))) throw error
    }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export type LoadBuildOptions = {
  /** Folders to look for an installed `@kubb/build` from, in order, such as the project's. */
  roots: Array<string>
  /** The CLI's own folder, which finds a `@kubb/build` installed next to it, such as by `npx --package`. */
  cliRoot?: string
  /** The `@kubb/build` version to fetch when none is installed: the CLI's own. */
  version?: string
  /**
   * Folder the fetched versions are kept in.
   * @default '~/.kubb/cache/build'
   */
  cacheDir?: string
  /** Called before the fetch starts, to say what is happening. */
  onFetch?: (message: string) => void
  /** Fetches `@kubb/build` into the cache folder. Tests replace it. */
  install?: typeof installBuild
}

/**
 * Loads `@kubb/build`: the project's install, then one next to the CLI, then the CLI's version from the Kubb cache, which
 * it fetches with npm when missing. It is not a CLI dependency, so `kubb` stays small for those who never publish a build.
 */
export async function loadBuild({
  roots,
  cliRoot = path.dirname(fileURLToPath(import.meta.url)),
  version = cliVersion,
  cacheDir = resolveKubbDir(path.join('cache', 'build')),
  onFetch,
  install = installBuild,
}: LoadBuildOptions): Promise<BuildModule> {
  const cached = path.join(cacheDir, version)
  for (const from of [...roots, cliRoot]) {
    const entry = await resolveFrom(from)
    if (entry) return load(entry)
  }

  // Only the cache folder itself: a walk up from it would accept any version in the home folder's `node_modules`.
  const cachedEntry = await entryIn(cached)
  if (cachedEntry) return load(cachedEntry)

  onFetch?.(`Fetching ${PACKAGE_NAME}@${version}, since the project does not install it`)
  try {
    await install({ dir: cached, version })
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependency: ${PACKAGE_NAME}. Could not fetch ${PACKAGE_NAME}@${version}: ${getErrorMessage(error)}`,
      help: `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`,
    })
  }
  const entry = await entryIn(cached)
  if (!entry)
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependency: ${PACKAGE_NAME}. The fetch of ${PACKAGE_NAME}@${version} left no package behind.`,
      help: `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`,
    })

  return load(entry)
}
