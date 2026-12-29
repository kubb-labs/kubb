import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { type Agent, type AgentName, detect, resolveCommand } from 'package-manager-detector'
import { x } from 'tinyexec'
import { LOCKFILES, lockfileIntegrity } from './lockfile.ts'

export type PackageManagerName = Extract<AgentName, 'npm' | 'pnpm' | 'yarn' | 'bun'>

/**
 * Where {@link PackageManager.install} saves its packages: `dev` to `devDependencies`, `prod` to `dependencies`.
 */
export type InstallMode = 'dev' | 'prod'

/** The commands {@link PackageManager.command} can print. */
export type PackageManagerCommand = 'add' | 'uninstall' | 'run'

export type InstallOptions = {
  packages: Array<string>
  /**
   * Where the packages are saved.
   * @default 'dev'
   */
  mode?: InstallMode
  /** Receives each output line while the install runs. */
  onLine?: (line: string) => void
}

export type PackageManagerOptions = {
  name: PackageManagerName
  /** The agent to resolve commands for, such as `yarn@berry`. Defaults to `name`. */
  agent?: Agent
  /** The folder the commands run in. Defaults to `process.cwd()`. */
  cwd?: string
}

/**
 * Subcommands that create a `package.json`; `package-manager-detector` has no `init` command.
 */
const initCommands: Record<PackageManagerName, ReadonlyArray<string>> = { npm: ['init', '-y'], pnpm: ['init'], yarn: ['init', '-y'], bun: ['init', '-y'] }

const OUTPUT_LINES = 20
const RUN_TIMEOUT_MS = 5 * 60_000
const INFO_TIMEOUT_MS = 60_000
const INTEGRITY_PATTERN = /^sha512-[A-Za-z0-9+/]+={0,2}$/

/**
 * The command that prints one version's `dist.integrity` from the project's registry, and how to read
 * it from the output. Each package manager reads its own registry and credentials, so Kubb never
 * reads `.npmrc`.
 */
function integrityCommand(agent: Agent, spec: string): { args: Array<string>; read: (stdout: string) => unknown } {
  if (agent === 'yarn@berry') return { args: ['npm', 'info', spec, '--fields', 'dist', '--json'], read: (stdout) => JSON.parse(stdout).dist?.integrity }
  if (agent === 'yarn') return { args: ['info', spec, 'dist.integrity', '--json'], read: (stdout) => JSON.parse(stdout).data }
  if (agent === 'bun') return { args: ['info', spec, 'dist.integrity'], read: (stdout) => stdout.trim() }
  return { args: ['view', spec, 'dist.integrity'], read: (stdout) => stdout.trim() }
}

/**
 * A project's package manager, with the commands every Kubb command shares: install, uninstall,
 * `package.json` creation, and the text of a command for a dry run or a hint. Make one with {@link createPackageManager}.
 *
 * @example
 * ```ts
 * const packageManager = await createPackageManager({ cwd })
 * await packageManager.install({ packages: ['@kubb/plugin-zod@5.4.8'] })
 * packageManager.command('run', ['generate']) // 'pnpm run generate'
 * ```
 */
export class PackageManager {
  readonly name: PackageManagerName
  readonly agent: Agent
  readonly cwd: string

  constructor({ name, agent = name, cwd = process.cwd() }: PackageManagerOptions) {
    this.name = name
    this.agent = agent
    this.cwd = cwd
  }

  /** The command a person would type, such as `pnpm run generate`. */
  command(command: PackageManagerCommand, args: Array<string>): string {
    const resolved = resolveCommand(this.agent, command, args)!
    return [resolved.command, ...resolved.args].join(' ')
  }

  /**
   * Installs `packages` at `cwd` with the add command. `dev`, the default, saves them to `devDependencies`, and `prod` to
   * `dependencies`. A failed install keeps the end of the output in the error.
   */
  async install(options: InstallOptions): Promise<void> {
    await this.#run('add', this.#addArgs(options), options.onLine)
  }

  /**
   * The `sha512-<base64>` integrity the project's registry lists for `spec`, such as
   * `@kubb/plugin-zod@5.4.8`, read with the package manager's own info command. `undefined` when the
   * command fails, times out, or prints no SHA-512 integrity.
   */
  async integrity(spec: string): Promise<string | undefined> {
    const { args, read } = integrityCommand(this.agent, spec)
    try {
      // A timeout rejects even with `throwOnError: false`, so the call stays inside the `try`.
      const result = await x(this.name, args, {
        nodeOptions: { cwd: this.cwd, stdio: ['ignore', 'pipe', 'pipe'] },
        timeout: INFO_TIMEOUT_MS,
        throwOnError: false,
      })
      if (result.exitCode !== 0) return undefined
      const integrity = read(result.stdout)
      return typeof integrity === 'string' && INTEGRITY_PATTERN.test(integrity) ? integrity : undefined
    } catch {
      return undefined
    }
  }

  /**
   * The `sha512-<base64>` integrity the project's lockfile records for `spec` after an install, read
   * from the nearest lockfile of this package manager at or above `cwd`. `undefined` when there is no
   * such lockfile or it lists no SHA-512 hash, as Yarn Berry and `bun.lockb` do.
   */
  async installedIntegrity(spec: string): Promise<string | undefined> {
    const lockfile = LOCKFILES[this.agent]
    const at = spec.lastIndexOf('@')
    if (!lockfile || at <= 0) return undefined
    for (let dir = resolve(this.cwd); ; dir = dirname(dir)) {
      const text = await readFile(join(dir, lockfile), 'utf8').catch(() => undefined)
      if (text !== undefined) {
        try {
          return lockfileIntegrity({ agent: this.agent, text, name: spec.slice(0, at), version: spec.slice(at + 1) })
        } catch {
          return undefined
        }
      }
      if (dirname(dir) === dir) return undefined
    }
  }

  uninstall({ packages, onLine }: { packages: Array<string>; onLine?: (line: string) => void }): Promise<void> {
    return this.#run('uninstall', packages, onLine)
  }

  async init(): Promise<void> {
    await x(this.name, [...initCommands[this.name]], {
      nodeOptions: { cwd: this.cwd, stdio: 'inherit' },
      throwOnError: true,
    })
  }

  // npm and pnpm follow a `save-dev` setting in `.npmrc` unless the command says where to save. yarn and bun save to
  // `dependencies` by default.
  #saveProd(): Array<string> {
    return this.agent.startsWith('npm') || this.agent.startsWith('pnpm') ? ['--save-prod'] : []
  }

  #addArgs({ packages, mode = 'dev' }: Omit<InstallOptions, 'onLine'>): Array<string> {
    return [...(mode === 'dev' ? ['-D'] : this.#saveProd()), ...packages]
  }

  async #run(command: PackageManagerCommand, args: Array<string>, onLine?: (line: string) => void): Promise<void> {
    const { command: bin, args: resolved } = resolveCommand(this.agent, command, args)!
    // No stdin, so a package manager that wants input fails instead of waiting. The timeout ends a stalled run.
    const result = x(bin, resolved, {
      nodeOptions: { cwd: this.cwd, stdio: ['ignore', 'pipe', 'pipe'] },
      timeout: RUN_TIMEOUT_MS,
      throwOnError: false,
    })
    const lines: Array<string> = []
    for await (const line of result) {
      lines.push(line)
      onLine?.(line)
    }
    if (result.exitCode === 0) return
    if (result.exitCode === undefined) throw new Error(`\`${bin} ${resolved.join(' ')}\` timed out after ${RUN_TIMEOUT_MS / 60_000} minutes`)

    const output = lines.slice(-OUTPUT_LINES).join('\n')
    throw new Error(`\`${bin} ${resolved.join(' ')}\` failed with exit code ${result.exitCode}${output ? `:\n${output}` : ''}`)
  }
}

/**
 * Detects the package manager in `cwd`: the `packageManager` field in `package.json`, then a lock file, then `npm`.
 * Parent folders are searched only with `searchParents`, so a workspace package finds the lock file at the repository root.
 */
export async function createPackageManager({
  cwd = process.cwd(),
  searchParents = false,
}: { cwd?: string; searchParents?: boolean } = {}): Promise<PackageManager> {
  const found = await detect({ cwd, stopDir: searchParents ? undefined : cwd, strategies: ['packageManager-field', 'lockfile'] })
  return found && found.name in initCommands
    ? new PackageManager({ name: found.name as PackageManagerName, agent: found.agent, cwd })
    : new PackageManager({ name: 'npm', cwd })
}
