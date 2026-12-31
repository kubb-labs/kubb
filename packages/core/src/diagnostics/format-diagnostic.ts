import { stripVTControlCharacters, styleText } from 'node:util'
import { getErrorChain, redactUrls } from '@internals/utils'
import { type DiagnosticCode, diagnosticCode, docsUrl, explain } from './diagnostic-catalog.ts'
import type { Diagnostic, DiagnosticLocation, DiagnosticSeverity, ProblemDiagnostic } from './diagnostics.ts'

// Same test as `Diagnostics.isProblem`, kept here so this file imports only types from `Diagnostics.ts`.
const isProblem = (diagnostic: Diagnostic): diagnostic is ProblemDiagnostic => (diagnostic.kind ?? 'problem') === 'problem'

/** A problem's `help`, or the catalog fix. `info` gets none: its catalog fix says no action is needed. */
function getHelp(problem: ProblemDiagnostic): string | undefined {
  if (problem.help || problem.severity === 'info') return problem.help
  return explain(problem.code)?.fix
}

/** The `cause` chain's messages, outermost first, minus those `message` already contains. A cause can quote a URL with its password. */
function getCauses(problem: ProblemDiagnostic): Array<string> {
  return getErrorChain(problem.cause)
    .map((error) => ({ name: error.name, message: redactUrls(error.message) }))
    .filter(({ message }) => !problem.message.includes(message))
    .map(({ name, message }) => (name === 'Error' ? message : `${name}: ${message}`))
}

/** The root cause's stack, which starts with its message. */
function getRootStack(problem: ProblemDiagnostic): string | undefined {
  const stack = getErrorChain(problem.cause).at(-1)?.stack

  return stack && redactUrls(stack)
}

/**
 * Accent color per severity, which paints the icon in the `human` layout (red error, yellow
 * warning, blue info). The code itself stays dim.
 */
const severityStyle: Record<DiagnosticSeverity, 'red' | 'yellow' | 'blue'> = {
  error: 'red',
  warning: 'yellow',
  info: 'blue',
}

const severityIcon: Record<DiagnosticSeverity, string> = {
  error: '✖',
  warning: '⚠',
  info: 'ℹ',
}

/**
 * How {@link format} renders a diagnostic.
 */
export type DiagnosticFormatOptions = {
  /**
   * Who reads the output.
   * - `'agent'` spells out every detail on labeled rows
   * - `'human'` keeps it short and links to the docs
   * @default 'agent'
   */
  audience?: 'agent' | 'human' | undefined
  /**
   * Show the root cause's full stack.
   */
  verbose?: boolean | undefined
  /**
   * Columns the `human` headline fills, so the code lines up at the right edge.
   * @default 0
   */
  width?: number | undefined
  /**
   * Where the diagnostic's pointer sits in the input file, when the host resolved it. Replaces the
   * pointer on the `at` row, and an error's `human` layout draws `frame` under it.
   */
  position?: (DiagnosticPosition & { frame?: Array<string> | undefined }) | undefined
}

/**
 * Where a diagnostic's pointer sits in the input file: the file relative to the working directory,
 * and the 1-based line and column.
 */
export type DiagnosticPosition = { file: string; line: number; column: number }

/**
 * Codes for a crash, which carry the root cause's stack.
 */
export const crashCodes: ReadonlySet<DiagnosticCode> = new Set([
  diagnosticCode.unknown,
  diagnosticCode.internalError,
  diagnosticCode.pluginFailed,
  diagnosticCode.adapterFailed,
])

/**
 * A {@link Diagnostic} reduced to its JSON-safe fields plus a `docsUrl`, for
 * machine-readable output, such as the MCP tools. Replaces the
 * non-serializable `cause` with its message chain and drops the `kind`/`duration` bookkeeping.
 */
export type SerializedDiagnostic = {
  code: DiagnosticCode
  severity: DiagnosticSeverity
  message: string
  /**
   * Catalog title.
   */
  title?: string
  /**
   * Catalog cause.
   */
  cause?: string
  location?: DiagnosticLocation
  /**
   * The diagnostic's `help`, or the catalog fix.
   */
  help?: string
  plugin?: string
  issues?: string
  /**
   * Messages of the underlying errors, outermost first.
   */
  causes?: Array<string>
  /**
   * Root cause's stack, for `KUBB_UNKNOWN`, `KUBB_INTERNAL_ERROR`, and `*_FAILED` codes.
   */
  stack?: string
  /**
   * The kubb.dev docs link for the code, omitted for the unknown fallback.
   */
  docsUrl?: string
}

/**
 * Reduces a diagnostic to its JSON-safe fields plus a `docsUrl`, for machine-readable
 * consumers, with the catalog `title`, `cause`, and fix, and the `cause` error as `causes` and
 * `stack`. Absent optional fields are omitted.
 */
export function serialize(diagnostic: Diagnostic): SerializedDiagnostic {
  const problem = isProblem(diagnostic) ? diagnostic : undefined
  const doc = problem ? explain(problem.code) : undefined
  const help = problem ? getHelp(problem) : undefined
  const causes = problem ? getCauses(problem) : []
  const stack = problem && crashCodes.has(problem.code) ? getRootStack(problem) : undefined
  return {
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(doc ? { title: doc.title, cause: doc.cause } : {}),
    ...(problem?.location ? { location: problem.location } : {}),
    ...(help ? { help } : {}),
    ...(problem?.plugin ? { plugin: problem.plugin } : {}),
    ...(problem?.issues ? { issues: problem.issues } : {}),
    ...(causes.length ? { causes } : {}),
    ...(stack ? { stack } : {}),
    ...(diagnostic.code === diagnosticCode.unknown ? {} : { docsUrl: docsUrl(diagnostic.code) }),
  }
}

type Paint = typeof styleText

const plain: Paint = (_format, text) => text

/**
 * What both layouts of {@link format} print, worked out once from the diagnostic.
 */
type FormatParts = {
  problem: ProblemDiagnostic | undefined
  firstLine: string
  /** The message's lines after the first, without the blank ones. */
  rest: Array<string>
  pointer: string | undefined
  /** The `file:line:column` of the resolved position. */
  at: string | undefined
  help: string | undefined
  causes: Array<string>
  /** The root cause's stack frames, indented and painted. */
  frames: Array<string> | undefined
}

function getPointer(problem: ProblemDiagnostic | undefined): string | undefined {
  return problem?.location && 'pointer' in problem.location ? problem.location.pointer : undefined
}

/** A crash shows three frames to an agent. `verbose` shows the full stack to everyone. */
function getFrames({
  problem,
  human,
  verbose,
  paint,
}: {
  problem: ProblemDiagnostic | undefined
  human: boolean
  verbose: boolean
  paint: Paint
}): Array<string> | undefined {
  if (!problem) return undefined
  const stack = verbose || (!human && crashCodes.has(problem.code)) ? getRootStack(problem) : undefined

  return stack
    ?.split('\n')
    .slice(1, verbose ? undefined : 4)
    .map((frame) => `    ${paint('dim', frame.trim())}`)
}

function formatAgent(diagnostic: Diagnostic, { problem, firstLine, rest, pointer, at, help, causes, frames }: FormatParts): Array<string> {
  const { code, severity } = diagnostic
  const details = rest.map((line) => `  ${line}`)
  const row = (label: string, value: string | undefined) => {
    if (value) details.push(`  ${label}: ${value}`)
  }
  // `''` is the root pointer, which adds nothing to a position.
  row('at', at && pointer ? `${at} (${pointer})` : (at ?? pointer))
  if (problem && severity !== 'info') row('why', explain(problem.code)?.cause)
  row('fix', help)
  for (const cause of causes) row('caused by', cause)
  if (frames?.length) details.push('  stack:', ...frames)
  if (code !== diagnosticCode.unknown) row('docs', docsUrl(code))
  row('report', problem?.issues)

  return [`${severity} ${code}${problem?.plugin ? ` [${problem.plugin}]` : ''}: ${firstLine}`, ...details]
}

/** The icon and the bold first line, with the dim code at the right edge of `width`. */
function getHumanHeadline({ diagnostic, firstLine, width }: { diagnostic: Diagnostic; firstLine: string; width: number }): Array<string> {
  const { code, severity } = diagnostic
  const left = `${styleText(severityStyle[severity], severityIcon[severity])} ${styleText('bold', firstLine)}`
  const gap = width - stripVTControlCharacters(left).length - code.length
  // A headline too long to share its row with the code would wrap mid-code, so the code drops to its own right-aligned row.
  return width && gap < 2
    ? [left, `${' '.repeat(Math.max(0, width - code.length))}${styleText('dim', code)}`]
    : [`${left}${' '.repeat(Math.max(2, gap))}${styleText('dim', code)}`]
}

/** A dim row label, padded so short labels line up. */
function getRowLabel(name: string): string {
  return styleText('dim', name.length < 4 ? name.padEnd(4) : `${name} `)
}

function formatHuman(
  diagnostic: Diagnostic,
  { problem, firstLine, rest, pointer, at, help, causes, frames }: FormatParts,
  { width, position }: { width: number; position: DiagnosticFormatOptions['position'] },
): Array<string> {
  const { code, severity } = diagnostic
  const where = at ?? pointer
  const headline = getHumanHeadline({ diagnostic, firstLine, width })

  const frame = rest.map((line) => `  ${styleText('dim', line)}`)
  const rows: Array<[label: string, value: string | undefined]> = [
    ['at', where && styleText('cyan', where)],
    ['fix', help],
  ]
  if (severity !== 'error') {
    const first = rows.find(([, value]) => value)
    return [...headline, ...frame, ...(first ? [`  ${getRowLabel(first[0])} ${first[1]}`] : [])]
  }
  rows.push(['caused by', causes[0]], ['report', problem?.issues && styleText('cyan', problem.issues)])

  const codeFrame = (position?.frame ?? []).map((line) => `    ${line}`)
  const details = [...frame, ...rows.flatMap(([name, value]) => (value ? [`  ${getRowLabel(name)} ${value}`, ...(name === 'at' ? codeFrame : [])] : []))]
  if (frames?.length) details.push(`  ${styleText('dim', 'stack')}`, ...frames)
  if (code !== diagnosticCode.unknown) {
    details.push(`  ${styleText('dim', '↳ Learn more')}  ${styleText('cyan', docsUrl(code).replace(/^https:\/\//, ''))}`)
  }

  return [...headline, ...details]
}

/**
 * Renders a {@link Diagnostic} as lines: a headline, then indented detail rows. `agent` (the default)
 * prints uncolored labeled rows (`at:`, `why:`, `fix:`, `caused by:`, `stack:` for a crash,
 * `docs:`, `report:`). `human` prints an icon, the bold message, and the code aligned to `width`,
 * with `at`, `fix`, the first cause, and `Learn more` for an error, and one row for a warning.
 * `verbose` adds the full stack.
 */
export function format(diagnostic: Diagnostic, { audience = 'agent', verbose = false, width = 0, position }: DiagnosticFormatOptions = {}): Array<string> {
  const problem = isProblem(diagnostic) ? diagnostic : undefined
  const human = audience === 'human'
  const [firstLine = '', ...rest] = diagnostic.message.split('\n')
  const parts: FormatParts = {
    problem,
    firstLine,
    rest: rest.filter((line) => line.trim()),
    pointer: getPointer(problem),
    at: position ? `${position.file}:${position.line}:${position.column}` : undefined,
    help: problem ? getHelp(problem) : undefined,
    causes: problem ? getCauses(problem) : [],
    frames: getFrames({ problem, human, verbose, paint: human ? styleText : plain }),
  }

  return human ? formatHuman(diagnostic, parts, { width, position }) : formatAgent(diagnostic, parts)
}
