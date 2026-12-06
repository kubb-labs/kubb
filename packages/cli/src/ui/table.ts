import { styleText } from 'node:util'
import { logBlock } from './log.ts'

/** Pads each column to its widest cell, one line per row. */
export function formatTable(rows: ReadonlyArray<ReadonlyArray<string>>): Array<string> {
  const widths = Array.from({ length: Math.max(0, ...rows.map((row) => row.length)) }, (_, index) => Math.max(...rows.map((row) => row[index]?.length ?? 0)))
  return rows.map((row) =>
    row
      .map((cell, index) => cell.padEnd(widths[index]!))
      .join('  ')
      .trimEnd(),
  )
}

/** Prints `rows` under a dim `header`, then each `footer` line dimmed. */
export function logTable({ header, rows, footer = [] }: { header: Array<string>; rows: Array<Array<string>>; footer?: Array<string> }): void {
  const [head, ...body] = formatTable([header, ...rows])
  logBlock([styleText('dim', head!), ...body, ...footer.map((line) => styleText('dim', line))])
}
