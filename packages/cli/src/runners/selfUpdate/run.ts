import process from 'node:process'
import { getErrorMessage } from '@internals/utils'
import { version } from '../../../package.json'
import { createInstaller } from '../../packageManager/Installer.ts'
import { createInstallation, type Installation, type ProjectDependency } from '../../packageManager/Installation.ts'
import { createPackageManager, PackageManager } from '../../packageManager/PackageManager.ts'
import { logOutro } from '../../ui/intro.ts'
import { logError, logInfo } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { exitCode, exitCodeOf } from '../../utils/exitCode.ts'
import { isOutdated } from '../../utils/registry.ts'
import { getLatestVersion } from '../../utils/updateCheck.ts'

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

    const installation = await createInstallation({ binPath })
    const { spec, packageName } = installation
    const names = `${packageName} v${latest}`

    if (installation.kind === 'temporary') {
      logOutro(`This run comes from a temporary download. Run \`npx ${spec}\` to use v${latest}.`)
      return
    }
    if (installation.kind === 'volta') {
      logOutro(`Kubb was installed with Volta. Run \`volta install ${spec}\` to update to v${latest}.`)
      return
    }

    if (installation.globalPackageManager) {
      const packageManager = new PackageManager({ name: installation.globalPackageManager, cwd })
      if (dryRun) {
        logOutro(`Would run \`${packageManager.command('global', [spec])}\` to update v${version} → v${latest}`)
        return
      }
      await createInstaller({ packageManager }).installGlobal({ packages: [spec], names })
      logOutro(`Updated Kubb v${version} → v${latest}`)
      return
    }

    await updateProject({ installation, cwd, dryRun, latest })
  } catch (error) {
    logError(getErrorMessage(error))
    process.exitCode = exitCodeOf(error)
  }
}

type ProjectUpdate = { installation: Installation; cwd: string; dryRun: boolean; latest: string }

/** Updates the dependency the project at or above `cwd` lists, with that project's package manager. */
async function updateProject({ installation, cwd, dryRun, latest }: ProjectUpdate): Promise<void> {
  const dependency: ProjectDependency | undefined = await installation.findDependency(cwd)
  if (!dependency) {
    logError(`No package.json at or above ${cwd} lists ${installation.packageName}. Run the command in the project that installs Kubb.`)
    process.exitCode = exitCode.failure
    return
  }
  const packageManager = await createPackageManager({ cwd: dependency.root, searchParents: true })
  const request = { packages: [installation.spec], mode: dependency.mode, workspaceRoot: true }
  if (dryRun) {
    logOutro(`Would run \`${await packageManager.installCommand(request)}\` in ${dependency.root} to update v${version} → v${latest}`)
    return
  }
  await createInstaller({ packageManager }).install({ ...request, names: `${installation.packageName} v${latest}` })
  logInfo('Run `kubb update` to update the installed extensions too.')
  logOutro(`Updated Kubb v${version} → v${latest}`)
}
