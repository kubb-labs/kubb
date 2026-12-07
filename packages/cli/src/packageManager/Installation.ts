import { access, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { InstallMode, PackageManagerName } from './PackageManager.ts'

/**
 * How the running `kubb` was installed, read from the path of its bin file.
 * `global` and `local` can be updated in place. `volta` and `temporary` print what to run instead.
 */
export type InstallationKind = { kind: 'global'; packageManager: PackageManagerName } | { kind: 'volta' } | { kind: 'temporary' } | { kind: 'local' }

/** Where a project lists the package: the nearest folder at or above `cwd` whose `package.json` does, and in which dependency list. */
export type ProjectDependency = { root: string; mode: InstallMode }

// Checked in order on the lowercased path with forward slashes. Volta comes before npm, since its folders also hold `lib/node_modules`.
// The global ones are anchored to the folder layout of each package manager, so a project at `/work/pnpm/global/app` is not
// taken for a global install. npm prefixes vary too much for that, and `confirm` checks them on disk.
const MARKERS: ReadonlyArray<[marker: RegExp, installation: InstallationKind]> = [
  [/\/_npx\//, { kind: 'temporary' }],
  [/\/pnpm\/dlx\//, { kind: 'temporary' }],
  [/\/bunx-/, { kind: 'temporary' }],
  [/\/xfs-/, { kind: 'temporary' }],
  [/\/\.volta\//, { kind: 'volta' }],
  [/\/pnpm\/global\/v?\d+\/(node_modules|\.pnpm)\//, { kind: 'global', packageManager: 'pnpm' }],
  [/\/yarn\/(data\/)?global\/node_modules\//, { kind: 'global', packageManager: 'yarn' }],
  [/\/\.bun\/install\/global\/node_modules\//, { kind: 'global', packageManager: 'bun' }],
  [/\/lib\/node_modules\//, { kind: 'global', packageManager: 'npm' }],
  [/\/npm\/node_modules\//, { kind: 'global', packageManager: 'npm' }],
]

const toPosix = (file: string): string => file.replaceAll('\\', '/')

/**
 * Tells from `binPath`, the real path of the running bin file, which package manager installed `kubb` and whether
 * the install is global. A path no marker matches is a project dependency.
 *
 * @example
 * ```ts
 * detectInstallation('/home/me/.local/share/pnpm/global/5/node_modules/kubb/bin/kubb.js')
 * // { kind: 'global', packageManager: 'pnpm' }
 * ```
 */
export function detectInstallation(binPath: string): InstallationKind {
  const normalized = toPosix(binPath).toLowerCase()
  return MARKERS.find(([marker]) => marker.test(normalized))?.[1] ?? { kind: 'local' }
}

/**
 * Whether the folder above the first `node_modules` in `binPath` holds a `package.json`. An npm global prefix never
 * does, so a project in a folder named `lib` or `npm` is not taken for a global install.
 */
async function isInsideProject(binPath: string): Promise<boolean> {
  const index = toPosix(binPath).indexOf('/node_modules/')
  if (index === -1) return false
  return access(path.join(binPath.slice(0, index), 'package.json')).then(
    () => true,
    () => false,
  )
}

/**
 * Checks an npm or unmatched result of {@link detectInstallation} against the folders on disk. A `lib` or `npm` folder that is
 * a project is a project dependency. A path no marker matches, such as an nvm-windows or custom npm prefix, is a global npm
 * install when no `package.json` sits above its first `node_modules`.
 */
async function confirm({ detected, binPath }: { detected: InstallationKind; binPath: string }): Promise<InstallationKind> {
  const isNpm = detected.kind === 'global' && detected.packageManager === 'npm'
  if (!isNpm && detected.kind !== 'local') return detected
  if (!toPosix(binPath).includes('/node_modules/')) return detected
  return (await isInsideProject(binPath)) ? { kind: 'local' } : { kind: 'global', packageManager: 'npm' }
}

/** The name of the package that owns the bin file, `kubb` or `@kubb/cli`, so the update installs the same one. */
async function readPackageName(binPath: string): Promise<string> {
  const manifest = path.join(path.dirname(path.dirname(binPath)), 'package.json')
  const { name } = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
  return typeof name === 'string' ? name : 'kubb'
}

/**
 * The running Kubb CLI as installed on this machine: which package it is, and how it got here. `kubb self-update` reads it
 * to pick the command that updates the same copy. Make one with {@link createInstallation}.
 *
 * @example
 * ```ts
 * const installation = await createInstallation({ binPath: process.argv[1] })
 * installation.spec // 'kubb@latest'
 * ```
 */
export class Installation {
  readonly binPath: string
  readonly packageName: string
  readonly #how: InstallationKind

  constructor({ binPath, packageName, how }: { binPath: string; packageName: string; how: InstallationKind }) {
    this.binPath = binPath
    this.packageName = packageName
    this.#how = how
  }

  get kind(): InstallationKind['kind'] {
    return this.#how.kind
  }

  /** The package manager that installed a global copy, `undefined` for any other kind. */
  get globalPackageManager(): PackageManagerName | undefined {
    return this.#how.kind === 'global' ? this.#how.packageManager : undefined
  }

  /** The package and the tag an update installs, such as `kubb@latest`. */
  get spec(): string {
    return `${this.packageName}@latest`
  }

  /** Where the project at or above `cwd` lists this package, `undefined` when none does. */
  async findDependency(cwd: string): Promise<ProjectDependency | undefined> {
    for (let dir = cwd; ; dir = path.dirname(dir)) {
      const manifest = await readFile(path.join(dir, 'package.json'), 'utf8')
        .then((text) => JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> })
        .catch(() => undefined)
      if (manifest?.devDependencies?.[this.packageName]) return { root: dir, mode: 'dev' }
      if (manifest?.dependencies?.[this.packageName]) return { root: dir, mode: 'prod' }
      if (path.dirname(dir) === dir) return undefined
    }
  }
}

/** Reads how the Kubb CLI behind `binPath` is installed. `binPath` is followed through symlinks first. */
export async function createInstallation({ binPath }: { binPath: string }): Promise<Installation> {
  const real = await realpath(binPath).catch(() => binPath)
  const packageName = await readPackageName(real).catch(() => 'kubb')
  const how = await confirm({ detected: detectInstallation(real), binPath: real })
  return new Installation({ binPath: real, packageName, how })
}
