import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// Extensions are the user's to update, so a new image never moves them.
const EXTENSION = /^@kubb\/(plugin|adapter|parser)-/

type Manifest = { dependencies?: Record<string, string> }
type Lockfile = { packages?: Record<string, { version?: string }> }
export type RunOptions = { command: string; args: Array<string>; cwd: string }

export type ProjectRefresherOptions = {
  /**
   * The folder holding the `package.json` and `package-lock.json` the image installed.
   */
  image: string
  /**
   * Where `KUBB_RUNNER_ROOT`, the project folder, is read from.
   *
   * @default process.env
   */
  env?: { KUBB_RUNNER_ROOT?: string }
  /**
   * Runs the package manager. Tests pass their own.
   */
  run?: (options: RunOptions) => void
}

function runInherited({ command, args, cwd }: RunOptions): void {
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

/**
 * Keeps the project folder (a managed runner's volume) on the core packages of the image it runs in.
 * Plugins, adapters, and parsers stay at the versions the project has: the user updates those from
 * Studio with `kubb update`.
 */
class ProjectRefresher {
  #image: string
  #root: string
  #run: (options: RunOptions) => void

  constructor({ image, env = process.env, run = runInherited }: ProjectRefresherOptions) {
    this.#image = image
    this.#root = env.KUBB_RUNNER_ROOT ?? process.cwd()
    this.#run = run
  }

  get #stampFile(): string {
    return path.join(this.#root, 'node_modules', '.kubb-image')
  }

  /**
   * Runs before the runner on every start. When the image changed since the project folder was
   * filled, it moves the core packages (kubb and the runner's own dependencies) to the image's versions.
   */
  refresh(): void {
    // The stamp is a copy of the lockfile the project was last refreshed from.
    const lock = readFileSync(path.join(this.#image, 'package-lock.json'), 'utf8')
    const isRefreshed = existsSync(this.#stampFile) && readFileSync(this.#stampFile, 'utf8') === lock

    if (isRefreshed) return

    try {
      const core = this.#corePackages(lock)

      console.log(`[kubb-runner] The image changed since this project was installed; installing ${core.join(' ')}`)
      this.#run({ command: 'npm', args: ['install', ...core, '--legacy-peer-deps', '--no-audit', '--no-fund'], cwd: this.#root })
      writeFileSync(this.#stampFile, lock)
    } catch (error) {
      // Starting on the old packages beats not starting. The next start tries again.
      console.error('[kubb-runner] Could not refresh the project packages:', error instanceof Error ? error.message : error)
    }
  }

  // The exact versions the image installed, so the project matches the image the build checked.
  #corePackages(lock: string): Array<string> {
    const { dependencies = {} }: Manifest = JSON.parse(readFileSync(path.join(this.#image, 'package.json'), 'utf8'))
    const { packages = {} }: Lockfile = JSON.parse(lock)

    return Object.keys(dependencies)
      .filter((name) => !EXTENSION.test(name))
      .map((name) => `${name}@${packages[`node_modules/${name}`]?.version ?? dependencies[name]}`)
  }
}

export type { ProjectRefresher }

export function createProjectRefresher(options: ProjectRefresherOptions): ProjectRefresher {
  return new ProjectRefresher(options)
}
