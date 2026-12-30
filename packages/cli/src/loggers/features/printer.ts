import { relative, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { getInputPath, read } from '@internals/utils'
import type { Adapter, Config, Diagnostic, DiagnosticFormatOptions, FinishedCommand, KubbEvent, ProblemDiagnostic } from '@kubb/core'
import { Diagnostics, eventName, getEventSource, getInputKind } from '@kubb/core'
import { logLevel as logLevelMap } from '@internals/shared'
import { pluralize } from '../../ui/text.ts'
import { locateInSpec } from '../specFrame.ts'
import type { LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

export type PrinterOptions = { ctx: LoggerContext; spinner: Spinner }

export type PrinterState = {
  /** Whether diagnostics wait for the build to end. In plain output, errors and warnings wait too, so the verdict comes first. */
  holding: boolean
  /** Problems held back until the build ends. */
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

/**
 * Turns an error without a diagnostic code into a `KUBB_UNKNOWN` diagnostic, so the output alone says what broke and
 * where. The name tells a `TypeError` from a plain `Error`.
 */
function toUnknownProblem(error: Error): ProblemDiagnostic {
  const message = error.name === 'Error' || Diagnostics.isError(error) ? error.message : `${error.name}: ${error.message}`
  const help = Diagnostics.isError(error) ? error.diagnostic.help : undefined

  return { code: Diagnostics.code.unknown, severity: 'error', message, help, cause: error }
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

/** Warnings, errors and diagnostics: printed as they come, or held until the build ends, by plugin for a person and in the summary for plain output. */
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

  async push(event: KubbEvent): Promise<void> {
    if (event.type === eventName.message) this.#message(event)
    const diagnostic = event.type === eventName.diagnostic && getEventSource(event)
    if (diagnostic) await this.#report(diagnostic)
    const command = event.type === eventName.actionDone && getEventSource(event)
    if (command) this.#holdOutput(command)
  }

  #message(event: KubbEvent & { type: 'kubb:message' }): void {
    const { level, message } = event.data
    if (level === 'warn') this.#warn(event.data)
    // Unguarded: a failure stays visible even at silent.
    if (level === 'error') this.#fail(getEventSource(event) ?? new Error(message))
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

  #warn({ message, info }: { message: string; info?: string }): void {
    const { logLevel, human, writer, line } = this.#ctx
    if (logLevel < logLevelMap.warn) return

    const formatted = line(styleText('yellow', '⚠'), message, logLevel >= logLevelMap.info ? info : undefined)
    if (!human && this.state.holding) {
      this.state.notes.push(formatted)
      return
    }
    writer.warn(formatted)
  }

  #fail(error: Error): void {
    const { state } = this
    const { writer, human, text } = this.#ctx
    const problem = toUnknownProblem(error)
    const { message } = problem
    if (state.holding) state.diagnostics.push(problem)
    // The plain summary lists the build's errors with the result. A person sees an error as soon as it happens.
    if (!human && state.holding) {
      state.problems.push(problem)
      return
    }
    const [headline = '', ...details] = Diagnostics.format(problem, this.#formatOptions)

    if (!human) {
      writer.diagnostic([headline, ...details])
      return
    }

    // The writer draws the error symbol, so the message goes in bare.
    const drawn = this.#spinner.active
    if (drawn) this.#spinner.stop(message, 'failed')
    if (!drawn) writer.error(text(message))
    if (details.length) {
      writer.block(details.map(text))
    }
  }

  async #report(diagnostic: Diagnostic): Promise<void> {
    const { state } = this
    const { writer, silent, human, session } = this.#ctx
    // Silent still surfaces errors so failures stay visible. It drops warnings and info.
    if (silent && diagnostic.severity !== 'error') return
    if (Diagnostics.isUpdate(diagnostic)) {
      // The update notice is for a person who can act on it, not for CI or an agent.
      if (!human) return
      this.#spinner.stop()
      writer.update(
        [`\`v${diagnostic.currentVersion}\` → \`v${diagnostic.latestVersion}\``, 'Update the `kubb` package, then run `kubb update`'],
        'Update available for `Kubb`',
      )
      return
    }
    // A Studio run's problems show in Studio; its run line counts the errors.
    if (session || !Diagnostics.isProblem(diagnostic)) return
    // A held problem prints nothing yet, so the step that is running keeps its line and ends on its own heading.
    if (state.holding) {
      state.diagnostics.push(diagnostic)
      state.problems.push(diagnostic)
      return
    }

    this.#spinner.stop()
    await this.#writeProblems([diagnostic])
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
      problems.map((problem, index) => ({ plugin: problem.plugin ?? '', lines: formatted[index]! })),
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
          return (source ??= read(path).catch(() => undefined))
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

  /** `✖ Failed  1 error · 1 warning  in plugin-ts` once the build ended, or `✗ Generation failed` for a run that stopped early. */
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

export function createPrinter(options: PrinterOptions): Printer {
  return new Printer(options)
}
