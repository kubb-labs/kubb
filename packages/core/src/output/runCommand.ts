import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { nextTurn, toError } from '@internals/utils'
import { x } from 'tinyexec'
import type { Output, Result } from 'tinyexec'
import { host } from '../host.ts'
import type { Hookable } from '../hookable.ts'
import type { Run } from '../run.ts'
import type { KubbHooks } from '../types.ts'

/**
 * Outcome of one spawned command, also carried by the `kubb:command:end` event it emits.
 */
export type CommandResult =
  | { success: true; error: null }
  | {
      success: false
      error: Error
      stdout?: string
      stderr?: string
      /**
       * The exit code of a command that ran and failed. Unset when it could not start or was stopped.
       */
      exitCode?: number
    }

/**
 * A command that ended, with what it was called with. It is the source of the command's `kubb:action:end` event.
 */
export type FinishedCommand = CommandResult & { command: string; name?: string; args: ReadonlyArray<string> }

export type RunCommandOptions = {
  hooks: Hookable<KubbHooks>
  /**
   * Receives the command's `kubb:action:*` events.
   */
  run?: Run
  /** Executable to run, resolved on `PATH` and in every `node_modules/.bin` above `cwd`. */
  command: string
  args?: ReadonlyArray<string>
  /** Label shown instead of the command line, for example a `postGenerate` step name. */
  name?: string
  /** Working directory for the command. Defaults to the current process directory. */
  cwd?: string
  signal?: AbortSignal
}

const KILL_GRACE_MS = 2_000

// A child can print far more lines at once than a run queues, so its readers get a turn in between.
const LINES_PER_TURN = 256

type LineRelayOptions = { proc: Result; hooks: Hookable<KubbHooks>; run?: Run; id: string }

// Sends each line of the command's output, in order.
class LineRelay {
  readonly #hooks: Hookable<KubbHooks>
  readonly #run: Run | undefined
  readonly #id: string
  #count = 0
  #queue: Promise<void> = Promise.resolve()
  #error: Error | null = null

  constructor({ proc, hooks, run, id }: LineRelayOptions) {
    this.#hooks = hooks
    this.#run = run
    this.#id = id
    for (const input of [proc.process?.stdout, proc.process?.stderr]) {
      if (!input) continue
      createInterface({ input }).on('line', (line) => {
        this.#queue = this.#relay({ previous: this.#queue, line })
      })
    }
  }

  async #relay({ previous, line }: { previous: Promise<void>; line: string }): Promise<void> {
    await previous
    this.#run?.emit({ type: 'kubb:action:output', data: { id: this.#id, line } })
    if (++this.#count % LINES_PER_TURN === 0) await nextTurn()
    try {
      await this.#hooks.callHook('kubb:command:line', { id: this.#id, line })
    } catch (error) {
      this.#recordError(error)
    }
  }

  #recordError(error: unknown): void {
    this.#error ??= toError(error)
  }

  get error(): Error | null {
    return this.#error
  }

  whenDrained(): Promise<void> {
    return this.#queue
  }
}

type WaitForCommandOptions = LineRelayOptions & { commandLine: string }

async function waitForCommand({ proc, hooks, run, id, commandLine }: WaitForCommandOptions): Promise<CommandResult> {
  let childError: Error | null = null
  let killTimer: NodeJS.Timeout | undefined
  proc.process?.once('error', (error) => {
    childError = error
    // An abort only asks the child to stop; one that swallows SIGTERM would otherwise hang the run.
    killTimer = setTimeout(() => proc.kill('SIGKILL'), KILL_GRACE_MS).unref()
  })
  const relay = new LineRelay({ proc, hooks, run, id })
  const output = await Promise.resolve(proc).catch(() => null)
  clearTimeout(killTimer)
  await relay.whenDrained()

  const error = childError ?? relay.error
  if (error) return { success: false, error }

  return toCommandResult({ output, commandLine })
}

function toCommandResult({ output, commandLine }: { output: Output | null; commandLine: string }): CommandResult {
  if (output?.exitCode === 0) return { success: true, error: null }

  const exitCode = output?.exitCode
  const reason = exitCode === undefined ? 'did not finish' : `exited with code ${exitCode}`

  return { success: false, error: new Error(`\`${commandLine}\` ${reason}`), stdout: output?.stdout, stderr: output?.stderr, exitCode }
}

/**
 * Spawns a command and announces it through `kubb:command:start`, `kubb:command:line` and `kubb:command:end`.
 * A failure returns `success: false` instead of throwing, so the caller reports it once.
 */
export async function runCommand({ hooks, run, command, args = [], name, cwd = host.cwd(), signal }: RunCommandOptions): Promise<CommandResult> {
  const id = randomUUID()
  const start = { id, command, name, args }
  await hooks.callHook('kubb:command:start', start)
  run?.emit({ type: 'kubb:action:start', data: { kind: 'command', id, command, name, args: [...args] } })

  const proc = x(command, [...args], {
    signal,
    throwOnError: false,
    nodeOptions: { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' },
  })
  const result = await waitForCommand({ proc, hooks, run, id, commandLine: [command, ...args].join(' ') })
  const end = { id, command, name, args, ...result }
  await hooks.callHook('kubb:command:end', end)
  const { success, error } = result
  const data = {
    kind: 'command',
    id,
    command,
    name,
    args: [...args],
    success,
    exitCode: 'exitCode' in result ? result.exitCode : undefined,
    error: error ? { message: error.message, stack: error.stack } : undefined,
  }
  run?.emit({ type: 'kubb:action:end', data }, end)

  return result
}
