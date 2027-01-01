import { relative } from 'node:path'
import { styleText } from 'node:util'
import { defined, read } from '@internals/utils'
import { positionInSpec } from '../../../diagnostics/spec-position.ts'
import type { Adapter, Diagnostic, DiagnosticLocation, DiagnosticPosition, ProblemDiagnostic } from '../../../index.ts'
import { Diagnostics } from '../../../diagnostics/diagnostics.ts'
import { getInputKind } from '../../../input/input.ts'

/**
 * A location in source text, with a terminal code frame that underlines it.
 */
export type SpecPosition = {
  line: number
  column: number
  frame: Array<string>
}

/**
 * Where `location` sits in `source` according to its adapter, with a code frame. `undefined` when the adapter cannot place it.
 */
export function locateInSpec({ adapter, source, location }: { adapter: Adapter; source: string; location: DiagnosticLocation }): SpecPosition | undefined {
  const position = positionInSpec({ adapter, source, location })
  if (!position) return undefined
  const { line, column, length, starts } = position
  const lineText = (number: number) => source.slice(starts[number - 1], number < starts.length ? defined(starts[number]) - 1 : source.length).replace(/\r$/, '')
  const text = lineText(line)
  const width = String(line).length
  const gutter = (number?: number) => styleText('dim', `${number === undefined ? ''.padStart(width) : String(number).padStart(width)} │`)
  const carets = '^'.repeat(Math.max(1, Math.min(length, text.length - column + 1)))
  return {
    line,
    column,
    frame: [
      ...(line > 1 ? [`${gutter(line - 1)} ${lineText(line - 1)}`] : []),
      `${gutter(line)} ${text}`,
      `${gutter()} ${' '.repeat(column - 1)}${styleText('red', carets)}`,
    ],
  }
}

/**
 * Where each problem with a `location` sits in `input`, for machine-readable reports, with `file` relative to `root`
 * as in Kubb Studio. Reads `input` once, and only when a problem needs it. Empty when `input` is not a local file or
 * the adapter cannot place a location.
 *
 * @example
 * `const positions = await locateDiagnostics({ adapter: config.adapter, input: '/app/openapi.yaml', root: '/app', diagnostics })`
 */
export async function locateDiagnostics({
  adapter,
  input,
  root,
  diagnostics,
}: {
  adapter: Adapter | undefined
  input: string | undefined
  root: string
  diagnostics: ReadonlyArray<Diagnostic>
}): Promise<Map<Diagnostic, DiagnosticPosition>> {
  const positions = new Map<Diagnostic, DiagnosticPosition>()
  const located = diagnostics.filter(
    (diagnostic): diagnostic is ProblemDiagnostic & { location: DiagnosticLocation } => Diagnostics.isProblem(diagnostic) && Boolean(diagnostic.location),
  )
  if (!adapter?.locate || !input || getInputKind(input) !== 'file' || !located.length) return positions
  const source = await read(input).catch(() => undefined)
  if (!source) return positions
  const file = relative(root, input)
  for (const diagnostic of located) {
    const position = locateInSpec({ adapter, source, location: diagnostic.location })
    if (position) positions.set(diagnostic, { file, line: position.line, column: position.column })
  }
  return positions
}
