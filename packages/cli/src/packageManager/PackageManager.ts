import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { type Agent, type AgentName, detect, resolveCommand } from 'package-manager-detector'
import { x } from 'tinyexec'

export type PackageManagerName = Extract<AgentName, 'npm' | 'pnpm' | 'yarn' | 'bun'>

/**
 * Where {@link PackageManager.install} saves its packages: `dev` to `devDependencies`, `prod` to `dependencies`.
 */
export type InstallMode = 'dev' | 'prod'

/** The commands {@link PackageManager.command} can print. */
export type PackageManagerCommand = 'add' | 'uninstall' | 'global' | 'run'

export type InstallOptions = {
  packages: Array<string>
  /**
   * Where the packages are saved.
   * @default 'dev'
   */
  mode?: InstallMode
  /**
   * Adds the flag pnpm and Yarn 1 need to add a dependency to a workspace root, where they refuse it otherwise.
   * Nothing is added outside a workspace root or for a package manager that needs no flag.
   * @default false
   */
  workspaceRoot?: boolean
  /** Receives each output line while the install runs. */
  onLine?: (line: string) => void
}

export type PackageManagerOptions = {
  name: PackageManagerName
  /** The agent `package-manager-detector` resolves commands for, such as `yarn@berry`. Defaults to `name`. */
  agent?: Agent
  /** The folder the commands run in. Defaults to `process.cwd()`. */
  cwd?: string
}

/**
 * Subcommands that create a `package.json`; `package-manager-detector` has no `init` command.
 */
const initCommands: Record<PackageManagerName, ReadonlyArray<string>> = { npm: ['init', '-y'], pnpm: ['init'], yarn: ['init', '-y'], bun: ['init', '-y'] }

/** How many trailing lines of a failed run's output the error keeps. */
const OUTPUT_LINES = 20
const RUN_TIMEOUT_MS = 5 * 60_000

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  )

/**
 * A project's package manager, with the commands every Kubb command shares: install, global install, uninstall,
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

  /** The command a person would type, such as `pnpm add -g kubb@latest`. */
  command(command: PackageManagerCommand, args: Array<string>): string {
    const resolved = resolveCommand(this.agent, command, args)!
    return [resolved.command, ...resolved.args].join(' ')
  }

  /**
   * The flag that adds a dependency to the workspace root at `cwd`: `-w` for a pnpm workspace, `-W` for a Yarn 1 workspace.
   * `undefined` when `cwd` is not a workspace root, or the package manager needs no flag, as Yarn 2 and later.
   */
  async workspaceRootFlag(): Promise<string | undefined> {
    if (this.name === 'pnpm') return (await exists(path.join(this.cwd, 'pnpm-workspace.yaml'))) ? '-w' : undefined
    // `yarn` is Yarn 1; Yarn 2 and later add to a workspace root without a flag.
    if (this.agent === 'yarn') {
      const manifest = await readFile(path.join(this.cwd, 'package.json'), 'utf8')
        .then((text) => JSON.parse(text) as { workspaces?: unknown })
        .catch(() => undefined)
      return manifest?.workspaces ? '-W' : undefined
    }
    return undefined
  }

  /** The command {@link install} runs, for a dry run. */
  async installCommand(options: Omit<InstallOptions, 'onLine'>): Promise<string> {
    return this.command('add', await this.#addArgs(options))
  }

  /**
   * Installs `packages` at `cwd` with the add command. `dev`, the default, saves them to `devDependencies`, and `prod` to
   * `dependencies`. A failed install keeps the end of the output in the error.
   */
  async install(options: InstallOptions): Promise<void> {
    await this.#run('add', await this.#addArgs(options), options.onLine)
  }

  /** Installs `packages` globally with the global add command, such as `pnpm add -g`, like {@link install}. */
  installGlobal({ packages, onLine }: { packages: Array<string>; onLine?: (line: string) => void }): Promise<void> {
    return this.#run('global', packages, onLine)
  }

  /** Removes `packages` at `cwd` with the remove command, like {@link install}. */
  uninstall({ packages, onLine }: { packages: Array<string>; onLine?: (line: string) => void }): Promise<void> {
    return this.#run('uninstall', packages, onLine)
  }

  /** Creates a `package.json` at `cwd`, printing the package manager's own output. */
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

  async #addArgs({ packages, mode = 'dev', workspaceRoot = false }: Omit<InstallOptions, 'onLine'>): Promise<Array<string>> {
    const flag = workspaceRoot ? await this.workspaceRootFlag() : undefined
    return [...(mode === 'dev' ? ['-D'] : this.#saveProd()), ...(flag ? [flag] : []), ...packages]
  }

  /** Runs `command` with `args` at `cwd` and sends each output line to `onLine`. A failed run keeps the end of the output in the error. */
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
