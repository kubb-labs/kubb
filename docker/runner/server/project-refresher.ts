import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// Extensions are the user's to update, so a new image never moves them.
const EXTENSION = /^@kubb\/(plugin|adapter)-/

// A prerelease image installs packed archives, which its package.json lists as `file:packages/<name>.tgz`.
const ARCHIVE = /^file:.*packages\/[^/]+\.tgz$/

type Manifest = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
type Lockfile = { packages?: Record<string, { version?: string }> }
export type RunOptions = { command: string; args: Array<string>; cwd: string }

export type ProjectRefresherOptions = {
  /** The folder holding the `package.json` and `package-lock.json` the image installed, and its `packages/` archives. */
  image: string
  env?: { KUBB_RUNNER_ROOT?: string | undefined } | undefined
  /** Runs the package manager. Tests pass their own. */
  run?: ((options: RunOptions) => void) | undefined
}

function readDependencies(folder: string): Record<string, string> {
  const file = path.join(folder, 'package.json')
  if (!existsSync(file)) return {}
  const { dependencies, devDependencies }: Manifest = JSON.parse(readFileSync(file, 'utf8'))

  return { ...devDependencies, ...dependencies }
}

function runInherited({ command, args, cwd }: RunOptions): void {
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

/**
 * Keeps the project folder (a managed runner's volume) on the core packages of the image it runs in.
 * Plugins and adapters stay at the versions the project has: the user updates those from
 * Studio with `kubb update`.
 */
class ProjectRefresher {
  readonly #image: string
  readonly #root: string
  readonly #run: (options: RunOptions) => void

  constructor({ image, env = process.env, run = runInherited }: ProjectRefresherOptions) {
    this.#image = image
    this.#root = env.KUBB_RUNNER_ROOT ?? process.cwd()
    this.#run = run
  }

  /** Runs on every start, and installs the image's core packages only when the image changed. */
  refresh(): void {
    // The stamp is a copy of the lockfile the project was last refreshed from.
    const lock = readFileSync(path.join(this.#image, 'package-lock.json'), 'utf8')
    const stamp = path.join(this.#root, 'node_modules', '.kubb-image')
    if (existsSync(stamp) && readFileSync(stamp, 'utf8') === lock) return

    try {
      const core = this.#corePackages(lock)

      console.log(`[kubb-runner] The image changed since this project was installed; installing ${core.join(' ')}`)
      this.#run({ command: 'npm', args: ['install', ...core, '--legacy-peer-deps', '--no-audit', '--no-fund'], cwd: this.#root })
      writeFileSync(stamp, lock)
    } catch (error) {
      // Starting on the old packages beats not starting. The next start tries again.
      console.error('[kubb-runner] Could not refresh the project packages:', error instanceof Error ? error.message : error)
    }
  }

  // The exact packages the image installed, so the project matches the image the build checked. An archive in the
  // project came from an earlier image and not from the user, so this image replaces it too.
  #corePackages(lock: string): Array<string> {
    const dependencies = readDependencies(this.#image)
    const { packages = {} }: Lockfile = JSON.parse(lock)
    const archived = Object.entries(readDependencies(this.#root)).flatMap(([name, spec]) => (ARCHIVE.test(spec) ? [name] : []))
    const names = Object.keys(dependencies).filter((name) => !EXTENSION.test(name) || ARCHIVE.test(dependencies[name] ?? ''))

    return [...new Set([...names, ...archived])].flatMap((name) => {
      const spec = dependencies[name] ?? ''
      if (ARCHIVE.test(spec)) return [path.join(this.#image, spec.slice('file:'.length))]
      const version = packages[`node_modules/${name}`]?.version ?? spec

      return version ? [`${name}@${version}`] : []
    })
  }
}

export type { ProjectRefresher }

export function createProjectRefresher(options: ProjectRefresherOptions): ProjectRefresher {
  return new ProjectRefresher(options)
}
