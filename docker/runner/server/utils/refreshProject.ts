import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// Extensions are the user's to update, so a new image never moves them.
const EXTENSION = /^@kubb\/(plugin|adapter|parser)-/

type Manifest = { dependencies?: Record<string, string> }
type Lockfile = { packages?: Record<string, { version?: string }> }

function runInherited({ command, args, cwd }: { command: string; args: Array<string>; cwd: string }): void {
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

function errorMessage(error: unknown): unknown {
  return error instanceof Error ? error.message : error
}

/**
 * Runs before the runner on every start. When the image changed since the project folder (a managed
 * runner's volume) was filled, it moves the core packages (kubb and the runner's own dependencies) to
 * the image's versions. Plugins, adapters, and parsers stay at the versions the project has: the user
 * updates those from Studio with `kubb update`.
 *
 * The project folder is `KUBB_RUNNER_ROOT`, and `image` holds the `package.json` and `package-lock.json`
 * the image installed.
 */
export function refreshProject({
  image,
  env = process.env,
  run = runInherited,
}: {
  image: string
  env?: { KUBB_RUNNER_ROOT?: string }
  run?: (options: { command: string; args: Array<string>; cwd: string }) => void
}): void {
  const root = env.KUBB_RUNNER_ROOT ?? process.cwd()
  const stampFile = path.join(root, 'node_modules', '.kubb-image')
  // The stamp is a copy of the lockfile the project was last refreshed from.
  const lock = readFileSync(path.join(image, 'package-lock.json'), 'utf8')
  const refreshed = existsSync(stampFile) && readFileSync(stampFile, 'utf8') === lock

  if (refreshed) return

  try {
    const { dependencies = {} }: Manifest = JSON.parse(readFileSync(path.join(image, 'package.json'), 'utf8'))
    const { packages = {} }: Lockfile = JSON.parse(lock)
    // The exact versions the image installed, so the project matches the image the build checked.
    const core = Object.keys(dependencies)
      .filter((name) => !EXTENSION.test(name))
      .map((name) => `${name}@${packages[`node_modules/${name}`]?.version ?? dependencies[name]}`)
    console.log(`[kubb-runner] The image changed since this project was installed; installing ${core.join(' ')}`)
    run({ command: 'npm', args: ['install', ...core, '--legacy-peer-deps', '--no-audit', '--no-fund'], cwd: root })
    writeFileSync(stampFile, lock)
  } catch (error) {
    // Starting on the old packages beats not starting. The next start tries again.
    console.error('[kubb-runner] Could not refresh the project packages:', errorMessage(error))
  }
}
