import { defined } from './defined.ts'
/**
 * Indents every non-empty line of `text` by `unit`, leaving blank lines empty.
 * @example
 * `indent({ text: 'a\n\nb' }) // '  a\n\n  b'`
 */
export function indent({ text, unit = '  ' }: { text: string; unit?: string }): string {
  if (!text) return ''
  return text
    .split('\n')
    .map((line) => (line.trim() ? `${unit}${line}` : ''))
    .join('\n')
}

/**
 * Strips the common leading whitespace and the surrounding blank lines, counting tabs and spaces alike, so indented template literals start at column zero.
 */
export function dedent(text: string): string {
  if (!text) return ''
  // Most text nodes are one line, so the common indent is its leading whitespace.
  if (!text.includes('\n')) return text.trim() ? text.trimStart() : ''

  const lines = text.split('\n')
  const indents = lines.map((line) => {
    const width = line.length - line.trimStart().length
    return width === line.length ? -1 : width
  })
  const start = indents.findIndex((width) => width !== -1)
  if (start === -1) return ''
  const end = indents.findLastIndex((width) => width !== -1)
  // `-1` marks a blank line. `reduce`, not `Math.min(...indents)`, which overflows the stack on very long text.
  const min = indents.reduce((lowest, width) => (width !== -1 && width < lowest ? width : lowest), Infinity)

  return lines
    .slice(start, end + 1)
    .map((line, i) => (indents[start + i] === -1 ? '' : line.slice(min)))
    .join('\n')
}

/**
 * Strips one matching pair of `"`, `'` or `` ` `` from both ends of `text`. Returns `text` unchanged without a matching pair.
 * @example
 * `unquote('"hello"') // 'hello'`
 */
export function unquote(text: string): string {
  if (text.length < 2) return text
  const first = text[0]
  return (first === '"' || first === "'" || first === '`') && text.at(-1) === first ? text.slice(1, -1) : text
}

/**
 * Returns `name` when it is free, otherwise the first free `name2`, `name3`, and so on.
 * @example
 * `uniqueName('Options', (name) => name === 'Options') // 'Options2'`
 */
export function uniqueName(name: string, isTaken: (candidate: string) => boolean): string {
  let candidate = name
  for (let suffix = 2; isTaken(candidate); suffix++) candidate = `${name}${suffix}`
  return candidate
}

/** The offset where each line of `text` starts, for {@link toPosition}. */
export function lineStarts(text: string): Array<number> {
  const starts = [0]
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) starts.push(index + 1)
  return starts
}

/** The 1-based line and column (UTF-16) of `offset`, from the {@link lineStarts} of the same text. */
export function toPosition(starts: ReadonlyArray<number>, offset: number): { line: number; column: number } {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (defined(starts[middle]) <= offset) low = middle
    else high = middle - 1
  }
  return { line: low + 1, column: offset - defined(starts[low]) + 1 }
}

/**
 * Counts a noun, so a message never reads `1 files`.
 */
export function pluralize(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`
}
