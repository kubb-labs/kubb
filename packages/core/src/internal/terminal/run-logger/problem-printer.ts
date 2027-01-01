import { relative, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { defined, pluralize, read } from '@internals/utils'
import { getInputPath } from '../../../diagnostics/spec-position.ts'
import type { Adapter, Config, DiagnosticFormatOptions, FinishedCommand, ProblemDiagnostic, RunEvent } from '../../../index.ts'
import { Diagnostics } from '../../../diagnostics/diagnostics.ts'
import { eventName } from '../../../run/events.ts'
import { getInputKind } from '../../../input/input.ts'
import { logLevel as logLevelMap } from '../../generation/log-level.ts'
import { locateInSpec } from './spec-frame.ts'
import type { LoggerContext } from './logger-context.ts'
import type { Spinner } from './run-spinner.ts'

// A spec that cannot be read gives a diagnostic without a frame.
async function readSource(path: string): Promise<string | undefined> {
  try {
    return await read(path)
  } catch {
    return undefined
  }
}

export type PrinterOptions = { ctx: LoggerContext; spinner: Spinner }

export type PrinterState = {
  /** Whether diagnostics wait for the generation to end. In plain output, errors and warnings wait too, so the verdict comes first. */
  holding: boolean
  /** Problems held back until the generation ends. */
  problems: Array<ProblemDiagnostic>
  /** Warnings held back in plain output, printed after the summary. */
  notes: Array<string>
  /** What a failed command wrote, held back in plain output and printed after the notes. */
  commandOutput: Array<string>
  /** Every problem of the running config, for the closing verdict. */
  diagnostics: Array<ProblemDiagnostic>
  /** A local-file input, which a located diagnostic points into; `load` parses it once, on the first such diagnostic. */
  spec: { path: string; adapter: Adapter; source: Promise<string | undefined> } | undefined
}

/** A failed command's own output, under the command it came from, without the blank lines at either end. */
function failedOutputLines({ command, name, args, ...result }: FinishedCommand): Array<string> {
  if (result.success) return []
  const output = [result.stdout, result.stderr]
    .filter(Boolean)
    .join('\n')
    .replace(/^\s*\n/, '')
    .trimEnd()

  return output ? [`output of \`${name ?? [command, ...args].join(' ')}\`:`, ...output.split('\n').map((line) => `  ${line}`)] : []
}

/** Warnings, errors and diagnostics: printed as they come, or held until the generation ends, by plugin for a person and in the summary for plain output. */
export class Printer {
  readonly state: PrinterState = { holding: false, problems: [], notes: [], commandOutput: [], diagnostics: [], spec: undefined }
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  readonly #formatOptions: DiagnosticFormatOptions

  constructor({ ctx, spinner }: PrinterOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
    const audience = ctx.human ? 'human' : 'agent'
    this.#formatOptions = {
      audience,
      verbose: ctx.logLevel >= logLevelMap.verbose,
      // The code lines up at the right edge, inside the group indent and the human view's per-problem indent.
      width: Math.min(process.stdout.columns || 80, 100) - (audience === 'human' ? 4 : 2),
    }
  }

  async push(event: RunEvent): Promise<void> {
    if (event.type === eventName.message && event.data.level === 'warn') this.#warn(event.data.message)
    const problem = event.type === eventName.diagnostic && event.source
    if (problem) await this.#report(problem)
    const command = event.type === eventName.actionDone && event.source
    if (command) this.#holdOutput(command)
  }

  // Silent output prints it at once. The rich view shows it under the command's step.
  #holdOutput(command: FinishedCommand): void {
    const { silent, human } = this.#ctx
    if (silent && !command.success) {
      if (command.stdout) console.log(command.stdout)
      if (command.stderr) console.error(command.stderr)
    }
    if (!silent && !human) this.state.commandOutput.push(...failedOutputLines(command))
  }

  #warn(message: string): void {
    const { silent, human, writer, text } = this.#ctx
    if (silent) return

    const formatted = text(`${styleText('yellow', '⚠')} ${message}`)
    if (!human && this.state.holding) {
      this.state.notes.push(formatted)
      return
    }
    writer.warn(formatted)
  }

  async #report(problem: ProblemDiagnostic): Promise<void> {
    const { state } = this
    const { silent, session } = this.#ctx
    // Silent still surfaces errors so failures stay visible. It drops warnings and info.
    if (silent && problem.severity !== 'error') return
    // A Studio run's problems show in Studio; its run line counts the errors.
    if (session) return
    // A held problem prints nothing yet, so the step that is running keeps its line and ends on its own heading.
    if (state.holding) {
      state.diagnostics.push(problem)
      state.problems.push(problem)
      return
    }

    this.#spinner.stop()
    await this.#writeProblems([problem])
  }

  // Format options for one problem, with its line and column in a local spec when its pointer resolves there.
  async #optionsFor(problem: ProblemDiagnostic): Promise<DiagnosticFormatOptions> {
    const { location } = problem
    const { spec } = this.state
    if (!location || !spec) {
      return this.#formatOptions
    }

    const source = await spec.source
    const position = source && locateInSpec({ adapter: spec.adapter, source, location })
    if (!position) {
      return this.#formatOptions
    }
    return { ...this.#formatOptions, position: { file: relative(process.cwd(), spec.path), ...position } }
  }

  // Prints problems grouped under their plugin's name, or for plain output in one block under `headline` when given.
  async #writeProblems(problems: ReadonlyArray<ProblemDiagnostic>, headline: ReadonlyArray<string> = []): Promise<void> {
    const { writer, human } = this.#ctx
    if (!problems.length) {
      return
    }
    const formatted = await Promise.all(problems.map(async (problem) => Diagnostics.format(problem, await this.#optionsFor(problem))))
    if (!human && headline.length) {
      writer.diagnostic([...headline, ...formatted.flatMap((lines) => ['', ...lines])])
      return
    }
    if (!human) {
      for (const lines of formatted) writer.diagnostic(lines)
      return
    }

    const byPlugin = Map.groupBy(
      problems.map((problem, index) => ({ plugin: problem.plugin ?? '', lines: defined(formatted[index]) })),
      ({ plugin }) => plugin,
    )
    const lines = [...byPlugin].flatMap(([plugin, group]) => [
      ...(plugin ? [` ${styleText('bold', plugin)}`, ''] : []),
      ...group.flatMap((entry) => [...entry.lines.map((entryLine) => `  ${entryLine}`), '']),
    ])
    writer.diagnostic(lines.slice(0, -1))
  }

  /** Points located diagnostics into the config's input when it is a local file. */
  setSpec(config: Config): void {
    const input = getInputPath(config)
    if (input && config.adapter?.locate && getInputKind(input) === 'file') {
      const path = resolve(config.root, input)
      // Read lazily, once, and only when a diagnostic needs a frame.
      let source: Promise<string | undefined> | undefined
      this.state.spec = {
        path,
        adapter: config.adapter,
        get source() {
          return (source ??= readSource(path))
        },
      }
    }
  }

  /** Prints the problems held back so far, under `headline` in plain output, and prints the next ones as they come. */
  flush(headline?: ReadonlyArray<string>): Promise<void> {
    this.state.holding = false

    return this.#writeProblems(this.state.problems.splice(0), headline)
  }

  /** Drops the held problems, which the plain summary listed, and prints the next ones as they come. */
  release(): void {
    Object.assign(this.state, { holding: false, problems: [] })
  }

  /** Prints what the plain summary leaves out, after its verdict: the warnings, then a failed command's own output. */
  flushNotes(): void {
    const { notes, commandOutput } = this.state
    if (notes.length) this.#ctx.writer.warn(notes.splice(0).join('\n'))
    if (commandOutput.length) this.#ctx.writer.raw(commandOutput.splice(0))
  }

  /** `✖ Failed  1 error · 1 warning  in plugin-ts` once the generation ended, or `✗ Generation failed` for a run that stopped early. */
  failedTitle(): string {
    const { errors, warnings } = Diagnostics.count(this.state.diagnostics)
    const counts = [errors && pluralize(errors, 'error'), warnings && pluralize(warnings, 'warning')].filter(Boolean).join(' · ')
    if (!counts) {
      return '✗ Generation failed'
    }
    const plugins = Diagnostics.failedPlugins(this.state.diagnostics)
    return `✖ Failed  ${counts}${plugins.length ? `  in ${plugins.join(', ')}` : ''}`
  }

  reset(): void {
    Object.assign(this.state, { holding: false, problems: [], notes: [], commandOutput: [], diagnostics: [], spec: undefined })
  }
}
