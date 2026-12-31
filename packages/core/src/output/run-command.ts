import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { getElapsedMs, nextTurn, toError } from '@internals/utils'
import { x } from 'tinyexec'
import type { Output, Result } from 'tinyexec'
import { host } from '../run/host.ts'
import { eventName, type KubbStep } from '../run/events.ts'
import type { Run } from '../run/create-run.ts'

/**
 * Outcome of one spawned command.
 */
export type CommandResult =
  // `error` is typed on both branches, so a caller reads `result.error?.message` without narrowing first.
  | { success: true; error?: undefined }
  | {
      success: false
      error: Error
      stdout?: string | undefined
      stderr?: string | undefined
      /**
       * The exit code of a command that ran and failed. Unset when it could not start or was stopped.
       */
      exitCode?: number | undefined
    }

/**
 * A command that ended, with what it was called with. It is the source of the command's `kubb:action:done` event.
 */
export type FinishedCommand = CommandResult & { command: string; name?: string | undefined; args: ReadonlyArray<string> }

export type RunCommandOptions = {
  /**
   * Receives the command's `kubb:action:*` events.
   */
  run?: Run | undefined
  /**
   * The step of the run the command belongs to.
   */
  step?: KubbStep | undefined
  /** Executable to run, resolved on `PATH` and in every `node_modules/.bin` above `cwd`. */
  command: string
  args?: ReadonlyArray<string> | undefined
  /** Label shown instead of the command line, for example a `postGenerate` step name. */
  name?: string | undefined
  /** Working directory for the command. Defaults to the current process directory. */
  cwd?: string | undefined
  signal?: AbortSignal | undefined
}

const KILL_GRACE_MS = 2_000

// `spawn` throws, instead of failing the child, when Node.js refuses the call, such as under `--permission` without `--allow-child-process`.
function trySpawn(spawn: () => Result): Result | Error {
  try {
    return spawn()
  } catch (error) {
    return toError(error)
  }
}

type WaitForCommandOptions = { proc: Result; run: Run | undefined; id: string; commandLine: string }

async function waitForCommand({ proc, run, id, commandLine }: WaitForCommandOptions): Promise<CommandResult> {
  let childError: Error | undefined
  let killTimer: NodeJS.Timeout | undefined
  proc.process?.once('error', (error) => {
    childError = error
    // An abort only asks the child to stop; one that swallows SIGTERM would otherwise hang the run.
    killTimer = setTimeout(() => proc.kill('SIGKILL'), KILL_GRACE_MS).unref()
  })
  const relayAfter = async (previous: Promise<void>, line: string): Promise<void> => {
    await previous
    run?.emit({ type: eventName.actionOutput, data: { id, line } })
    await nextTurn()
  }
  let relayed = Promise.resolve()
  // Without a run nobody reads the lines, so a quiet generation does not pay for them.
  for (const input of run ? [proc.process?.stdout, proc.process?.stderr] : []) {
    if (!input) continue
    createInterface({ input }).on('line', (line) => {
      // A child can print more lines at once than a run queues, so its reader gets a turn after each one.
      relayed = relayAfter(relayed, line)
    })
  }
  const output = await Promise.resolve(proc).catch(() => undefined)
  clearTimeout(killTimer)
  await relayed

  if (childError) return { success: false, error: childError }

  return toCommandResult({ output, commandLine })
}

function toCommandResult({ output, commandLine }: { output: Output | undefined; commandLine: string }): CommandResult {
  if (output?.exitCode === 0) return { success: true }

  const exitCode = output?.exitCode
  const reason = exitCode === undefined ? 'did not finish' : `exited with code ${exitCode}`

  return { success: false, error: new Error(`\`${commandLine}\` ${reason}`), stdout: output?.stdout, stderr: output?.stderr, exitCode }
}

/**
 * Spawns a command and sends its `kubb:action:start`, `kubb:action:output` and `kubb:action:done` events.
 * A failure returns `success: false` instead of throwing, so the caller reports it once.
 */
export async function runCommand({ run, step, command, args = [], name, cwd = host.cwd(), signal }: RunCommandOptions): Promise<CommandResult> {
  const hrStart = process.hrtime()
  const action = { kind: 'command', id: randomUUID(), step, command, name }
  const { id } = action
  run?.emit({ type: eventName.actionStart, data: { ...action, args: [...args] } })

  const proc = trySpawn(() =>
    x(command, [...args], {
      ...(signal && { signal }),
      throwOnError: false,
      nodeOptions: { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' },
    }),
  )
  const result: CommandResult =
    proc instanceof Error ? { success: false, error: proc } : await waitForCommand({ proc, run, id, commandLine: [command, ...args].join(' ') })
  const ended = { ...action, duration: Math.round(getElapsedMs(hrStart)) }
  run?.emit(
    {
      type: eventName.actionDone,
      data: result.success
        ? { ...ended, status: 'success' }
        : { ...ended, status: 'failed', error: { message: result.error.message }, exitCode: result.exitCode },
    },
    { command, name, args, ...result },
  )
  // A reader can cancel the run on this event, so it gets a turn before the caller starts the next command.
  if (run) await nextTurn()

  return result
}
