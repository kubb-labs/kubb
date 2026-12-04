import { relative } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { lineStarts, memo, read, toPosition } from '@internals/utils'
import type { Adapter, Diagnostic, DiagnosticLocation, DiagnosticPosition, ProblemDiagnostic } from '@kubb/core'
import { Diagnostics, getInputKind } from '@kubb/core'

/**
 * A location in source text, with a terminal code frame that underlines it.
 */
export type SpecPosition = {
  line: number
  column: number
  frame: Array<string>
}

// Diagnostics of one run share a source, so its line starts are indexed once. Splitting a large
// spec per diagnostic made code frames the slowest part of a run.
const startsBySource = memo.create<string, Array<number>>({ max: 1 })

/**
 * Where `location` sits in `source` according to its adapter, with a code frame. `undefined` when the adapter cannot place it.
 */
export function locateInSpec({ adapter, source, location }: { adapter: Adapter; source: string; location: DiagnosticLocation }): SpecPosition | undefined {
  try {
    const range = adapter.locate?.(source, location)
    if (!range) return undefined
    const starts = memo(startsBySource, source, () => lineStarts(source))
    const { line, column } = toPosition(starts, range.start)
    const lineText = (number: number) => source.slice(starts[number - 1], number < starts.length ? starts[number]! - 1 : source.length).replace(/\r$/, '')
    const text = lineText(line)
    const width = String(line).length
    const gutter = (number?: number) => styleText('dim', `${number === undefined ? ''.padStart(width) : String(number).padStart(width)} │`)
    const carets = '^'.repeat(Math.max(1, Math.min(range.end - range.start, text.length - column + 1)))
    return {
      line,
      column,
      frame: [
        ...(line > 1 ? [`${gutter(line - 1)} ${lineText(line - 1)}`] : []),
        `${gutter(line)} ${text}`,
        `${gutter()} ${' '.repeat(column - 1)}${styleText('red', carets)}`,
      ],
    }
  } catch {
    return undefined
  }
}

/**
 * Where each problem with a `location` sits in `input`, for machine-readable reports. Reads `input` once, and only
 * when a problem needs it. Empty when `input` is not a local file or the adapter cannot place a location.
 *
 * @example
 * `const positions = await locateDiagnostics({ adapter: config.adapter, input: '/app/openapi.yaml', diagnostics })`
 */
export async function locateDiagnostics({
  adapter,
  input,
  diagnostics,
}: {
  adapter: Adapter | undefined
  input: string | undefined
  diagnostics: ReadonlyArray<Diagnostic>
}): Promise<Map<Diagnostic, DiagnosticPosition>> {
  const positions = new Map<Diagnostic, DiagnosticPosition>()
  const located = diagnostics.filter(
    (diagnostic): diagnostic is ProblemDiagnostic & { location: DiagnosticLocation } => Diagnostics.isProblem(diagnostic) && Boolean(diagnostic.location),
  )
  if (!adapter?.locate || !input || getInputKind(input) !== 'file' || !located.length) return positions
  const source = await read(input).catch(() => undefined)
  if (!source) return positions
  const file = relative(process.cwd(), input)
  for (const diagnostic of located) {
    const position = locateInSpec({ adapter, source, location: diagnostic.location })
    if (position) positions.set(diagnostic, { file, line: position.line, column: position.column })
  }
  return positions
}
