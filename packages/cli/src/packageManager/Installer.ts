import { randomUUID } from 'node:crypto'
import process from 'node:process'
import * as clack from '@clack/prompts'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import { formatMs, getElapsedMs, getErrorMessage } from '@internals/utils'
import { emitRunEvent, toEventText } from '../ui/commandRun.ts'
import { createSpinner, withSpinner } from '../ui/spinner.ts'
import { pluralize } from '../ui/text.ts'
import { isRichOutput } from '../utils/env.ts'
import type { InstallMode, PackageManager } from './PackageManager.ts'

const LOG_LINES = 6

export type InstallerOptions = {
  packageManager: PackageManager
  /** A dry run installs nothing and reports what it would have done. */
  dryRun?: DryRunExtension
  /**
   * Prints one `Installed` line instead of the install log, for `--yes` runs.
   * @default false
   */
  plain?: boolean
}

export type InstallRequest = {
  packages: Array<string>
  /** What the messages call the packages, such as `@kubb/plugin-zod, zod`. */
  names: string
  /**
   * Where the packages are saved.
   * @default 'dev'
   */
  mode?: InstallMode
}

type Task = { message: (line: string) => void; error: (text: string) => void; success: (text: string) => void }

// clack's taskLog prints nothing at the end outside a TTY, so a plain terminal keeps the spinner writer.
// The failure keeps no log: the thrown error already carries the last lines.
function createTask(title: string): Task {
  if (isRichOutput()) {
    const log = clack.taskLog({ title, limit: LOG_LINES })
    return { message: (line) => log.message(line), error: (text) => log.error(text, { showLog: false }), success: (text) => log.success(text) }
  }
  const spinner = createSpinner()
  spinner.start(title)
  return { message: () => {}, error: (text) => spinner.error(text), success: (text) => spinner.stop(text) }
}

/**
 * Runs a {@link PackageManager} the way every Kubb command shows it: the install log while it runs, the time it took
 * when it ends, one `Installed` line with `plain`, and nothing at all on a dry run. A failed install keeps the output,
 * reports the failure and rethrows. Make one with {@link createInstaller}.
 *
 * @example
 * ```ts
 * const installer = createInstaller({ packageManager, dryRun })
 * await installer.install({ packages: ['@kubb/plugin-zod@5.4.8'], names: '@kubb/plugin-zod' })
 * ```
 */
export class Installer {
  readonly packageManager: PackageManager
  readonly #dryRun?: DryRunExtension
  readonly #plain: boolean

  constructor({ packageManager, dryRun, plain = false }: InstallerOptions) {
    this.packageManager = packageManager
    this.#dryRun = dryRun
    this.#plain = plain
  }

  install({ packages, names, mode = 'dev' }: InstallRequest): Promise<void> {
    return this.#track({
      names,
      packages,
      run: (onLine) => this.packageManager.install({ packages, mode, onLine }),
    })
  }

  async uninstall({ packages, names }: Pick<InstallRequest, 'packages' | 'names'>): Promise<void> {
    await withSpinner({
      step: 'uninstall',
      message: `Uninstalling ${names} with ${this.packageManager.name}`,
      promise: this.packageManager.uninstall({ packages }),
    })
  }

  async #track({ names, packages, run }: { names: string; packages: Array<string>; run: (onLine: (line: string) => void) => Promise<void> }): Promise<void> {
    const { name } = this.packageManager
    const dry = { message: `install ${pluralize(packages.length, 'package')} with ${name}` }
    // The install is one action in the run's events, with each line the package manager writes.
    const id = randomUUID()
    const action = { id, kind: 'install', name: names, command: name }
    const guarded = async (onLine: (line: string) => void): Promise<void> => {
      const report = (line: string) => {
        emitRunEvent({ type: 'kubb:action:output', data: { id, line: toEventText(line) } })
        onLine(line)
      }
      emitRunEvent({ type: 'kubb:action:start', data: action })
      try {
        if (this.#dryRun) await this.#dryRun.run(() => run(report), dry)
        else await run(report)
      } catch (error) {
        emitRunEvent({ type: 'kubb:action:end', data: { ...action, success: false, error: { message: toEventText(getErrorMessage(error)) } } })
        throw error
      }
      emitRunEvent({ type: 'kubb:action:end', data: { ...action, success: true } })
    }

    if (this.#plain) {
      await withSpinner({ message: '', promise: guarded(() => {}), done: () => `Installed ${names} with ${name}`, plain: true })
      return
    }

    const start = process.hrtime()
    const task = createTask(`Installing ${names} with ${name}`)
    try {
      await guarded(task.message)
    } catch (error) {
      task.error('Install failed')
      throw error
    }
    task.success(`Installed ${names} with ${name} in ${formatMs(getElapsedMs(start))}`)
  }
}

export function createInstaller(options: InstallerOptions): Installer {
  return new Installer(options)
}
