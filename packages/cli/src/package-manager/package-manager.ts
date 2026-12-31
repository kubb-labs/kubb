import process from 'node:process'
import { isKeyOf } from '@internals/utils'
import { type Agent, type AgentName, detect, type ResolvedCommand, resolveCommand } from 'package-manager-detector'
import { x } from 'tinyexec'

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
  mode?: InstallMode | undefined
  /** Receives each output line while the install runs. */
  onLine?: ((line: string) => void) | undefined
}

export type PackageManagerOptions = {
  name: PackageManagerName
  /** The agent to resolve commands for, such as `yarn@berry`. Defaults to `name`. */
  agent?: Agent | undefined
  /** The folder the commands run in. Defaults to `process.cwd()`. */
  cwd?: string | undefined
}

/**
 * Subcommands that create a `package.json`; `package-manager-detector` has no `init` command.
 */
const initCommands: Record<PackageManagerName, ReadonlyArray<string>> = { npm: ['init', '-y'], pnpm: ['init'], yarn: ['init', '-y'], bun: ['init', '-y'] }

const OUTPUT_LINES = 20
const RUN_TIMEOUT_MS = 5 * 60_000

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
    const resolved = this.#resolve(command, args)
    return [resolved.command, ...resolved.args].join(' ')
  }

  /**
   * Installs `packages` at `cwd` with the add command. `dev`, the default, saves them to `devDependencies`, and `prod` to
   * `dependencies`. A failed install keeps the end of the output in the error.
   */
  async install(options: InstallOptions): Promise<void> {
    await this.#run('add', this.#addArgs(options), options.onLine)
  }

  uninstall({ packages, onLine }: { packages: Array<string>; onLine?: ((line: string) => void) | undefined }): Promise<void> {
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

  // `resolveCommand` returns `null` for an agent that has no such command.
  #resolve(command: PackageManagerCommand, args: Array<string>): ResolvedCommand {
    const resolved = resolveCommand(this.agent, command, args)
    if (!resolved) throw new Error(`${this.agent} has no \`${command}\` command`)
    return resolved
  }

  async #run(command: PackageManagerCommand, args: Array<string>, onLine?: (line: string) => void): Promise<void> {
    const { command: bin, args: resolved } = this.#resolve(command, args)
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
}: { cwd?: string | undefined; searchParents?: boolean | undefined } = {}): Promise<PackageManager> {
  const found = await detect({ cwd, ...(!searchParents && { stopDir: cwd }), strategies: ['packageManager-field', 'lockfile'] })
  return found && isKeyOf(initCommands, found.name)
    ? new PackageManager({ name: found.name, agent: found.agent, cwd })
    : new PackageManager({ name: 'npm', cwd })
}
