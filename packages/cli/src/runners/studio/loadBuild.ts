import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getErrorMessage } from '@internals/utils'
import { Diagnostics, resolveKubbDir } from '@kubb/core'
import { PackageManager } from '../../packageManager/PackageManager.ts'
import { version as cliVersion } from '../../../package.json'

/** What the CLI uses from `@kubb/build`. */
export type BuildModule = Pick<typeof import('@kubb/build'), 'build'>

const PACKAGE_NAME = '@kubb/build'

/**
 * The ESM entry of the `@kubb/build` in the `node_modules` of `from` or a folder above it, like Node resolves a package,
 * or `undefined` when there is none. `NODE_PATH` and global folders are not searched.
 */
async function resolveFrom(from: string): Promise<string | undefined> {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const packageDir = path.join(dir, 'node_modules', ...PACKAGE_NAME.split('/'))
    const manifestPath = path.join(packageDir, 'package.json')
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { module?: string; exports?: { '.'?: { import?: { default?: string } } } }
      return path.join(packageDir, manifest.exports?.['.']?.import?.default ?? manifest.module ?? 'dist/index.js')
    }
    if (path.dirname(dir) === dir) return undefined
  }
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
    await new PackageManager({ name: 'npm', cwd: staging }).install({ packages: [`${PACKAGE_NAME}@${version}`], mode: 'prod' })
    await rename(staging, dir).catch((error: NodeJS.ErrnoException) => {
      // Another run installed it first.
      if (!existsSync(dir)) throw error
    })
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export type LoadBuildOptions = {
  /**
   * Folders to look for an installed `@kubb/build` from, in order, such as the project's.
   */
  roots: Array<string>
  /**
   * The CLI's own folder, which finds a `@kubb/build` installed next to it, such as by `npx --package`.
   */
  cliRoot?: string
  /**
   * The `@kubb/build` version to fetch when none is installed: the CLI's own.
   */
  version?: string
  /**
   * Folder the fetched versions are kept in.
   * @default '~/.kubb/cache/build'
   */
  cacheDir?: string
  /** Called before the fetch starts, to say what is happening. */
  onFetch?: (message: string) => void
  install?: typeof installBuild
  load?: (entry: string) => Promise<BuildModule>
}

/**
 * Loads `@kubb/build`: the one the project installs, then one next to the CLI, then the version matching the CLI that
 * an earlier run fetched. When there is none, it fetches that version with npm into the Kubb cache.
 * `@kubb/build` is not a dependency of the CLI, so `kubb` stays small for everyone who never publishes a build.
 */
export async function loadBuild({
  roots,
  cliRoot = path.dirname(fileURLToPath(import.meta.url)),
  version = cliVersion,
  cacheDir = resolveKubbDir(path.join('cache', 'build')),
  onFetch,
  install = installBuild,
  load = (entry) => import(pathToFileURL(entry).href) as Promise<BuildModule>,
}: LoadBuildOptions): Promise<BuildModule> {
  const cached = path.join(cacheDir, version)
  for (const from of [...roots, cliRoot, cached]) {
    const entry = await resolveFrom(from)
    if (entry) return load(entry)
  }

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
  const entry = await resolveFrom(cached)
  if (!entry)
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependency: ${PACKAGE_NAME}. The fetch of ${PACKAGE_NAME}@${version} left no package behind.`,
      help: `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`,
    })

  return load(entry)
}
