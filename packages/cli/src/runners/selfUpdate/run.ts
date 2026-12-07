import { access, readFile, realpath } from 'node:fs/promises'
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
import { addArgs, detectPackageManager, installGlobalPackages, installPackages, type PackageManagerInfo, type PackageManagerName } from '../init/utils.ts'
import { installWithSpinner } from '../installWithSpinner.ts'

/**
 * How the running `kubb` was installed, read from the path of its bin file.
 * `global` and `local` can be updated in place. `volta` and `temporary` print what to run instead.
 */
export type Installation = { kind: 'global'; packageManager: PackageManagerName } | { kind: 'volta' } | { kind: 'temporary' } | { kind: 'local' }

// Checked in order on the lowercased path with forward slashes. Volta comes before npm, since its folders also hold `lib/node_modules`.
// The global ones are anchored to the folder layout of each package manager, so a project at `/work/pnpm/global/app` is not
// taken for a global install. npm prefixes vary too much for that, and `confirmInstallation` checks them on disk.
const MARKERS: ReadonlyArray<[marker: RegExp, installation: Installation]> = [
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
  return MARKERS.find(([marker]) => marker.test(normalized))?.[1] ?? { kind: 'local' }
}

/**
 * Whether the folder above the first `node_modules` in `binPath` holds a `package.json`. An npm global prefix never
 * does, so a project in a folder named `lib` or `npm` is not taken for a global install.
 */
async function isInsideProject(binPath: string): Promise<boolean> {
  const index = binPath.replaceAll('\\', '/').indexOf('/node_modules/')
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
async function confirmInstallation({ detected, binPath }: { detected: Installation; binPath: string }): Promise<Installation> {
  const isNpm = detected.kind === 'global' && detected.packageManager === 'npm'
  if (!isNpm && detected.kind !== 'local') return detected
  if (!binPath.replaceAll('\\', '/').includes('/node_modules/')) return detected
  return (await isInsideProject(binPath)) ? { kind: 'local' } : { kind: 'global', packageManager: 'npm' }
}

/** The name of the package that owns the bin file, `kubb` or `@kubb/cli`, so the update installs the same one. */
async function readPackageName(binPath: string): Promise<string> {
  const manifest = path.join(path.dirname(path.dirname(binPath)), 'package.json')
  const { name } = JSON.parse(await readFile(manifest, 'utf8')) as { name?: unknown }
  return typeof name === 'string' ? name : 'kubb'
}

type ProjectDependency = {
  root: string
  mode: 'dev' | 'prod'
  /** Whether the `package.json` at `root` declares `workspaces`, which makes it a yarn workspace root. */
  workspaces: boolean
}

/**
 * The flag pnpm and yarn need to add a dependency to a workspace root, where they refuse it otherwise.
 * `undefined` for a folder that is not a workspace root or a package manager that needs none.
 */
async function workspaceRootFlag({
  dependency,
  packageManager,
}: {
  dependency: ProjectDependency
  packageManager: PackageManagerInfo
}): Promise<string | undefined> {
  if (packageManager.name === 'pnpm') {
    return access(path.join(dependency.root, 'pnpm-workspace.yaml')).then(
      () => '-w',
      () => undefined,
    )
  }
  // `yarn` is Yarn 1; Yarn 2 and later add to a workspace root without a flag.
  if (packageManager.agent === 'yarn' && dependency.workspaces) return '-W'
  return undefined
}

/** The nearest folder at or above `cwd` whose `package.json` lists `name`, and where it lists it. */
async function findProjectDependency({ cwd, name }: { cwd: string; name: string }): Promise<ProjectDependency | undefined> {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const manifest = await readFile(path.join(dir, 'package.json'), 'utf8')
      .then((text) => JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; workspaces?: unknown })
      .catch(() => undefined)
    const workspaces = !!manifest?.workspaces
    if (manifest?.devDependencies?.[name]) return { root: dir, mode: 'dev', workspaces }
    if (manifest?.dependencies?.[name]) return { root: dir, mode: 'prod', workspaces }
    if (path.dirname(dir) === dir) return undefined
  }
}

/** The command a person would type for `packageManager`'s `command` with `args`, such as `pnpm add -g kubb@latest`. */
function formatCommand({ packageManager, command, args }: { packageManager: PackageManagerInfo; command: 'add' | 'global'; args: Array<string> }): string {
  const resolved = resolveCommand(packageManager.agent, command, args)!
  return [resolved.command, ...resolved.args].join(' ')
}

export type SelfUpdateOptions = {
  /** Show what would be installed without installing it. */
  dryRun: boolean
  /** The running bin file. Defaults to `process.argv[1]`. */
  binPath?: string
  /** Where the search for the `package.json` that lists Kubb starts. Defaults to `process.cwd()`. */
  cwd?: string
}

/**
 * Updates the running Kubb CLI to the latest version on npm, with the package manager that installed it:
 * a global install with its global add command, a project dependency with the project's package manager.
 */
export async function run({ dryRun, binPath = process.argv[1] ?? '', cwd = process.cwd() }: SelfUpdateOptions): Promise<void> {
  try {
    const latest = await withSpinner({
      promise: getLatestVersion(new AbortController().signal, { fresh: true, timeoutMs: 10_000 }),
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
    const detected = detectInstallation(realBin)
    const installation = await confirmInstallation({ detected, binPath: realBin })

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
        logOutro(`Would run \`${formatCommand({ packageManager, command: 'global', args: [spec] })}\` to update v${version} → v${latest}`)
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
    const packageManager = await detectPackageManager(dependency.root, { searchParents: true })
    const rootFlag = await workspaceRootFlag({ dependency, packageManager })
    // The flag goes through as a package, since the add command passes every entry on to the package manager.
    const packages = rootFlag ? [rootFlag, spec] : [spec]
    if (dryRun) {
      const args = addArgs({ packages, packageManager, mode: dependency.mode })
      logOutro(`Would run \`${formatCommand({ packageManager, command: 'add', args })}\` in ${dependency.root} to update v${version} → v${latest}`)
      return
    }
    await installWithSpinner({
      packages,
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
