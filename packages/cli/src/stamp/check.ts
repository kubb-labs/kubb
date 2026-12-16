import { hash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { version } from '../../package.json'

/**
 * What an up-to-date run looked like, so the next run can tell that nothing changed without loading the config.
 * It is written only after `kubb-lock.json` confirmed the output is up to date.
 */
export type Stamp = {
  /**
   * The environment variables the config read, with a digest of each value. `null` for one that was not set.
   */
  env: Array<[name: string, digest: string | null]>
  /**
   * A digest of the whole environment, when the config listed every variable. `null` otherwise.
   */
  allEnv: string | null
  /**
   * The size and modification time of every file and folder the run depends on.
   */
  files: Array<[path: string, size: number, mtimeMs: number]>
  /**
   * Paths that did not exist, such as a config file that would take priority over the one that was loaded.
   */
  absent: Array<string>
  /**
   * The line to print when the stamp matches. `null` for a silent run.
   */
  message: string | null
}

export type StampKey = {
  cwd: string
  argv: ReadonlyArray<string>
}

type Environment = Record<string, string | undefined>

/**
 * A short digest of one environment variable. The value never reaches the stamp file.
 */
export function digestEnv({ name, value }: { name: string; value: string | undefined }): string | null {
  return value === undefined ? null : hash('sha256', `${name}=${value}`).slice(0, 16)
}

/**
 * One digest for every variable in `env`, so a variable that is added or removed changes it.
 */
export function digestAllEnv(env: Environment): string {
  const entries = Object.keys(env)
    .sort()
    .map((name) => [name, env[name]])

  return hash('sha256', JSON.stringify(entries)).slice(0, 16)
}

/**
 * The size and modification time of `path`, or `undefined` when it does not exist.
 */
export function statEntry(path: string): Stamp['files'][number] | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })

  return stat ? [path, stat.size, stat.mtimeMs] : undefined
}

/**
 * Where the stamp of a run is stored: the `node_modules/.cache/kubb` folder nearest to `cwd`. `undefined` without a
 * `node_modules` folder, since a shared temp folder is one any user of the machine can write.
 */
export function stampPath({ cwd, argv }: StampKey): string | undefined {
  // The Kubb version is part of the name, so an upgrade never reads a stamp from before it.
  const name = `stamp-${hash('sha256', JSON.stringify([version, cwd, argv])).slice(0, 16)}.json`
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const nodeModules = join(dir, 'node_modules')
    if (existsSync(nodeModules)) return join(nodeModules, '.cache', 'kubb', name)
    if (dirname(dir) === dir) return undefined
  }
}

function readStamp(file: string): Stamp | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Stamp
  } catch {
    return undefined
  }
}

function matches({ stamp, env }: { stamp: Stamp; env: Environment }): boolean {
  if (stamp.allEnv !== null && stamp.allEnv !== digestAllEnv(env)) return false
  if (stamp.env.some(([name, digest]) => digestEnv({ name, value: env[name] }) !== digest)) return false
  if (stamp.absent.some((path) => existsSync(path))) return false

  return stamp.files.every(([path, size, mtimeMs]) => {
    const stat = statSync(path, { throwIfNoEntry: false })
    return stat?.size === size && stat.mtimeMs === mtimeMs
  })
}

/**
 * The stamp of this run when nothing it depends on changed since it was written. Reads no config and no plugin, only
 * the size and modification time of each recorded file.
 *
 * @example
 * ```ts
 * const stamp = readFreshStamp({ cwd: process.cwd(), argv: ['generate'] })
 * if (stamp) console.log(stamp.message)
 * ```
 */
export function readFreshStamp({ cwd, argv, env = process.env }: StampKey & { env?: Environment }): Stamp | undefined {
  const file = stampPath({ cwd, argv })
  const stamp = file && readStamp(file)
  if (!stamp) return undefined

  try {
    return matches({ stamp, env }) ? stamp : undefined
  } catch {
    // A stamp this version cannot read is the same as no stamp.
    return undefined
  }
}

let checkedRun: StampKey | undefined

/**
 * The run {@link skipUpToDate} let through, or `undefined` when the CLI started without that check. Only such a run
 * writes a stamp, so a stamp is always read back under the key it was written with.
 */
export function getCheckedRun(): StampKey | undefined {
  return checkedRun
}

/**
 * Ends a `kubb generate` run before the CLI loads when the stamp of an earlier up-to-date run still matches.
 * Returns `false` when the CLI has to run.
 *
 * @example
 * ```ts
 * if (!skipUpToDate()) await run(process.argv.slice(2))
 * ```
 */
export function skipUpToDate({ cwd = process.cwd(), argv = process.argv.slice(2) }: Partial<StampKey> = {}): boolean {
  const stamp = readFreshStamp({ cwd, argv })
  if (!stamp) {
    checkedRun = { cwd, argv }
    return false
  }
  if (stamp.message !== null) console.log(stamp.message)

  return true
}
