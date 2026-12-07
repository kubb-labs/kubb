import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { getErrorMessage } from '@internals/utils'
import { resolveCommand } from 'package-manager-detector'
import { version } from '../../../package.json'
import { logOutro } from '../../ui/intro.ts'
import { logError, logInfo } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { exitCode, exitCodeOf } from '../../utils/exitCode.ts'
import { isOutdated } from '../../utils/registry.ts'
import { getLatestVersion } from '../../utils/updateCheck.ts'
import { detectPackageManager, installGlobalPackages, installPackages, type PackageManagerInfo, type PackageManagerName } from '../init/utils.ts'
import { installWithSpinner } from '../installWithSpinner.ts'

/**
 * How the running `kubb` was installed, read from the path of its bin file.
 * `global` and `local` can be updated in place. `volta` and `temporary` print what to run instead.
 */
export type Installation = { kind: 'global'; packageManager: PackageManagerName } | { kind: 'volta' } | { kind: 'temporary' } | { kind: 'local' }

// Checked in order on the lowercased path with forward slashes. Volta comes before npm, since its folders also hold `lib/node_modules`.
const MARKERS: ReadonlyArray<[marker: string, installation: Installation]> = [
  ['/_npx/', { kind: 'temporary' }],
  ['/dlx/', { kind: 'temporary' }],
  ['/bunx-', { kind: 'temporary' }],
  ['/xfs-', { kind: 'temporary' }],
  ['/.volta/', { kind: 'volta' }],
  ['/pnpm/global/', { kind: 'global', packageManager: 'pnpm' }],
  ['/yarn/global/', { kind: 'global', packageManager: 'yarn' }],
  ['/yarn/data/global/', { kind: 'global', packageManager: 'yarn' }],
  ['/.bun/install/global/', { kind: 'global', packageManager: 'bun' }],
  ['/lib/node_modules/', { kind: 'global', packageManager: 'npm' }],
  ['/npm/node_modules/', { kind: 'global', packageManager: 'npm' }],
]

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
export function detectInstallation(binPath: string): Installation {
  const normalized = binPath.replaceAll('\\', '/').toLowerCase()
  return MARKERS.find(([marker]) => normalized.includes(marker))?.[1] ?? { kind: 'local' }
}

/** The name of the package that owns the bin file, `kubb` or `@kubb/cli`, so the update installs the same one. */
async function readPackageName(binPath: string): Promise<string> {
  const manifest = path.join(path.dirname(path.dirname(binPath)), 'package.json')
  const { name } = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
  return typeof name === 'string' ? name : 'kubb'
}

type ProjectDependency = { root: string; mode: 'dev' | 'prod' }

/** The nearest folder at or above `cwd` whose `package.json` lists `name`, and where it lists it. */
async function findProjectDependency({ cwd, name }: { cwd: string; name: string }): Promise<ProjectDependency | undefined> {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const manifest = await readFile(path.join(dir, 'package.json'), 'utf8')
      .then((text) => JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> })
      .catch(() => undefined)
    if (manifest?.devDependencies?.[name]) return { root: dir, mode: 'dev' }
    if (manifest?.dependencies?.[name]) return { root: dir, mode: 'prod' }
    if (path.dirname(dir) === dir) return undefined
  }
}

/** The command a person would type for `packageManager`'s global install of `spec`, such as `pnpm add -g kubb@latest`. */
function globalCommand({ packageManager, spec }: { packageManager: PackageManagerInfo; spec: string }): string {
  const { command, args } = resolveCommand(packageManager.agent, 'global', [spec])!
  return [command, ...args].join(' ')
}

export type SelfUpdateOptions = {
  /** Show what would be installed without installing it. */
  dryRun: boolean
  /** The running bin file. Defaults to `process.argv[1]`. */
  binPath?: string
  cwd?: string
}

/**
 * Updates the running Kubb CLI to the latest version on npm, with the package manager that installed it:
 * a global install with its global add command, a project dependency with the project's package manager.
 */
export async function run({ dryRun, binPath = process.argv[1] ?? '', cwd = process.cwd() }: SelfUpdateOptions): Promise<void> {
  try {
    const latest = await withSpinner({
      promise: getLatestVersion(AbortSignal.timeout(10_000), { fresh: true }),
      message: 'Checking npm for the latest Kubb version',
    })
    if (!latest) {
      logError('Could not read the latest Kubb version from registry.npmjs.org. Check your network connection and try again.')
      process.exitCode = exitCode.failure
      return
    }
    if (!isOutdated({ installed: version, latest })) {
      logOutro(`Kubb v${version} is up to date`)
      return
    }

    const realBin = await realpath(binPath).catch(() => binPath)
    const name = await readPackageName(realBin).catch(() => 'kubb')
    const spec = `${name}@latest`
    const installation = detectInstallation(realBin)

    if (installation.kind === 'temporary') {
      logOutro(`This run comes from a temporary download. Run \`npx ${spec}\` to use v${latest}.`)
      return
    }
    if (installation.kind === 'volta') {
      logOutro(`Kubb was installed with Volta. Run \`volta install ${spec}\` to update to v${latest}.`)
      return
    }

    if (installation.kind === 'global') {
      const packageManager: PackageManagerInfo = { name: installation.packageManager, agent: installation.packageManager }
      if (dryRun) {
        logOutro(`Would run \`${globalCommand({ packageManager, spec })}\` to update v${version} → v${latest}`)
        return
      }
      await installWithSpinner({ packages: [spec], names: `${name} v${latest}`, packageManager, cwd, install: installGlobalPackages })
      logOutro(`Updated Kubb v${version} → v${latest}`)
      return
    }

    const dependency = await findProjectDependency({ cwd, name })
    if (!dependency) {
      logError(`No package.json at or above ${cwd} lists ${name}. Run the command in the project that installs Kubb.`)
      process.exitCode = exitCode.failure
      return
    }
    const packageManager = await detectPackageManager(dependency.root)
    if (dryRun) {
      logOutro(`Would install ${spec} in ${dependency.root} with ${packageManager.name} to update v${version} → v${latest}`)
      return
    }
    await installWithSpinner({
      packages: [spec],
      names: `${name} v${latest}`,
      packageManager,
      cwd: dependency.root,
      mode: dependency.mode,
      install: installPackages,
    })
    logInfo('Run `kubb update` to update the installed extensions too.')
    logOutro(`Updated Kubb v${version} → v${latest}`)
  } catch (error) {
    logError(getErrorMessage(error))
    process.exitCode = exitCodeOf(error)
  }
}
