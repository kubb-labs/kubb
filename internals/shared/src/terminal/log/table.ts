import { stripVTControlCharacters, styleText } from 'node:util'
import { defined } from '@internals/utils'
import { logBlock } from './log.ts'

/** The width a cell takes on screen: color codes from `styleText` take none. */
const visibleWidth = (cell: string): number => stripVTControlCharacters(cell).length

/** Pads each column to its widest cell, one line per row. */
export function formatTable(rows: ReadonlyArray<ReadonlyArray<string>>): Array<string> {
  const widths = Array.from({ length: Math.max(0, ...rows.map((row) => row.length)) }, (_, index) =>
    Math.max(...rows.map((row) => visibleWidth(row[index] ?? ''))),
  )
  return rows.map((row) =>
    row
      .map((cell, index) => cell + ' '.repeat(defined(widths[index]) - visibleWidth(cell)))
      .join('  ')
      .trimEnd(),
  )
}

/** Prints `rows` under a dim `header`, then each `footer` line dimmed. */
export function logTable({ header, rows, footer = [] }: { header: Array<string>; rows: Array<Array<string>>; footer?: Array<string> }): void {
  const [head, ...body] = formatTable([header, ...rows])
  logBlock([styleText('dim', defined(head)), ...body, ...footer.map((line) => styleText('dim', line))])
}
