import { defined } from '@internals/utils'
export { dedent, indent } from '@internals/utils'

// A raw line break would end the literal.
const quoteEscapes = new Map([
  ['\\', '\\\\'],
  ["'", "\\'"],
  ['\n', '\\n'],
  ['\r', '\\r'],
])

/**
 * A single-quoted string literal with backslashes, quotes and line breaks escaped. JavaScript, TypeScript and Python read it the same way.
 */
export function quote(value: string | number | boolean | undefined | null): string {
  if (value === undefined || value === null) return "''"
  return `'${String(value).replace(/[\\'\n\r]/g, (char) => defined(quoteEscapes.get(char)))}'`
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
