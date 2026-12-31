import { existsSync } from 'node:fs'
import { styleText } from 'node:util'
import { isPathInside } from '@internals/utils'
import { detectTool, FORMATTER_PREFERENCE, formatters, LINTER_PREFERENCE, linters, type ToolCommand, tokenize } from './output-tools.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Run } from '../run/create-run.ts'
import { eventName } from '../run/events.ts'
import type { Config } from '../config/config.ts'
import type { Diagnostic, ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import { runCommand } from './run-command.ts'
import { getSharedDir } from '../config/output-paths.ts'

/**
 * Whether anything runs over the output directory after the files are written. Only then can the
 * bytes on disk stop matching what Kubb wrote.
 */
export function hasOutputPasses({ output }: Pick<Config, 'output'>): boolean {
  return output.write !== false && Boolean(output.format || output.lint || output.postGenerate?.length)
}

export type RunOutputPassesOptions = {
  config: Config
  /**
   * Absolute directory the formatter and linter run over, together with `shared.path` when it sits outside it.
   */
  outputPath: string
  /**
   * Receives the steps, the commands, and the messages of the passes as events.
   */
  run?: Run | undefined
  signal?: AbortSignal | undefined
}

type ToolPass = {
  kind: 'format' | 'lint'
  label: string
  verb: string
  tools: Record<string, ToolCommand>
  preference: ReadonlyArray<string>
  code: ProblemDiagnostic['code']
}

/**
 * Format and lint are one pass over the output directory that differs only in these values.
 * `label` and `verb` are spelled out: deriving them from `kind` gives "lintter" and "lintting".
 */
const TOOL_PASSES: ReadonlyArray<ToolPass> = [
  { kind: 'format', label: 'formatter', verb: 'Formatting', tools: formatters, preference: FORMATTER_PREFERENCE, code: Diagnostics.code.formatFailed },
  { kind: 'lint', label: 'linter', verb: 'Linting', tools: linters, preference: LINTER_PREFERENCE, code: Diagnostics.code.lintFailed },
]

type PassContext = { run: Run | undefined; signal: AbortSignal | undefined }

type ToolPassRun = PassContext & { pass: ToolPass; setting: string; cwd: string; targets: Array<string> }

/**
 * Resolves `auto` to an installed tool and runs it. Returns the failure instead of throwing.
 */
async function runToolPass({ pass, setting, targets, run, cwd, signal }: ToolPassRun): Promise<Error | undefined> {
  const detected = setting === 'auto' ? await detectTool(pass.preference, cwd) : setting
  if (!detected) {
    const message = `No ${pass.label} found (${pass.preference.join(', ')}). Skipping ${pass.verb.toLowerCase()}.`
    run?.emit({ type: eventName.message, data: { level: 'warn', message } })
    return undefined
  }
  if (setting === 'auto') {
    const message = `Auto-detected ${pass.label}: ${styleText('dim', detected)}`
    run?.emit({ type: eventName.message, data: { level: 'info', message } })
  }

  const tool = pass.tools[detected]
  if (!tool) return undefined

  // Nothing to run over when a directory was never written: the tool would fail on an
  // empty target (oxlint with --no-ignore reports "No files found to lint").
  for (const target of targets.filter((candidate) => existsSync(candidate))) {
    const result = await runCommand({ run, step: pass.kind, command: tool.command, args: tool.args(target), cwd, signal })
    if (!result.success) return result.error
  }
  return undefined
}

type Report = (failure: { code: ProblemDiagnostic['code']; label: string; error: Error }) => void

async function runPostGenerate({ config, run, signal, report }: PassContext & { config: Config; report: Report }): Promise<void> {
  const commands = config.output.postGenerate ?? []
  if (commands.length === 0) return

  run?.emit({ type: eventName.stepStart, data: { step: 'commands' } })
  try {
    for (const entry of commands) {
      const { command, name } = typeof entry === 'string' ? { command: entry, name: undefined } : entry
      const [executable, ...args] = tokenize(command)
      if (!executable) continue

      const result = await runCommand({ run, step: 'commands', command: executable, args, name, cwd: config.root, signal })
      if (!result.success) report({ code: Diagnostics.code.postGenerateFailed, label: 'Post-generate command', error: result.error })
      signal?.throwIfAborted()
    }
  } finally {
    // Sent on an abort too, so a reader that opened a step on start can close it.
    run?.emit({ type: eventName.stepDone, data: { step: 'commands' } })
  }
}

/**
 * Runs `output.format`, `output.lint` and `output.postGenerate` over the generated output and
 * returns the diagnostics they produced. Each failure is emitted through `Diagnostics.emit` and
 * returned, so it reaches the summary and the exit code; the passes keep going so
 * one failing tool does not hide the next. `kubb.generate()` runs this after an error-free generation.
 *
 * @example
 * ```ts
 * const diagnostics = await runOutputPasses({ config, outputPath: '/repo/src/gen', run })
 * ```
 */
export async function runOutputPasses({ config, outputPath, run, signal }: RunOutputPassesOptions): Promise<Array<Diagnostic>> {
  const diagnostics: Array<Diagnostic> = []
  const report: Report = ({ code, label, error }) => {
    const diagnostic: ProblemDiagnostic = {
      code,
      severity: 'error',
      message: `${label} failed: ${error.message}`,
      help: 'Check that the tool is installed and that the command and its config are correct.',
      location: { kind: 'config' },
      cause: error,
    }
    diagnostics.push(diagnostic)
    Diagnostics.emit(run, diagnostic)
  }

  const sharedPath = getSharedDir(config)
  const roots = [...new Set(sharedPath ? [outputPath, sharedPath] : [outputPath])]
  // A directory inside another target is covered by it, so each tool runs over it once.
  const targets = roots.filter((target) => !roots.some((other) => other !== target && isPathInside(target, other)))

  for (const pass of TOOL_PASSES) {
    const setting = config.output[pass.kind]
    if (!setting) continue

    run?.emit({ type: eventName.stepStart, data: { step: pass.kind } })
    const error = await runToolPass({ pass, setting, targets, run, cwd: config.root, signal })
    if (error) report({ code: pass.code, label: pass.label, error })
    run?.emit({ type: eventName.stepDone, data: { step: pass.kind } })
    signal?.throwIfAborted()
  }

  await runPostGenerate({ config, run, signal, report })

  return diagnostics
}
