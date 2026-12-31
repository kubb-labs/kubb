import { memo, unescapePointerToken } from '@internals/utils'
import type { SourceRange } from '@kubb/core'

/**
 * Answers where a pointer is in a source, and where a `$ref` value is first used.
 */
export type Locator = {
  find(pointer: string): SourceRange | undefined
  findRef(ref: string): SourceRange | undefined
}

type Child = { at: number; range: SourceRange }

type Children = { keys: Map<string, Child>; items: Array<Child> }

const QUOTE = 34
const COMMA = 44
const BACKSLASH = 92
const OPEN_BRACKET = 91
const CLOSE_BRACKET = 93
const OPEN_BRACE = 123
const CLOSE_BRACE = 125

const refKey = '"$ref"'

function isSpace(code: number): boolean {
  return code === 32 || code === 10 || code === 13 || code === 9
}

function isOpen(code: number): boolean {
  return code === OPEN_BRACE || code === OPEN_BRACKET
}

function isClose(code: number): boolean {
  return code === CLOSE_BRACE || code === CLOSE_BRACKET
}

function skipSpace(source: string, at: number): number {
  let next = at
  while (isSpace(source.charCodeAt(next))) next++

  return next
}

// A quote after an odd number of backslashes is part of the string.
function isEscaped(source: string, at: number): boolean {
  let backslashes = 0
  while (source.charCodeAt(at - 1 - backslashes) === BACKSLASH) backslashes++

  return backslashes % 2 === 1
}

// The offset after the string that opens at `at`.
function endOfString(source: string, at: number): number {
  let end = source.indexOf('"', at + 1)
  while (end !== -1 && isEscaped(source, end)) end = source.indexOf('"', end + 1)

  return end === -1 ? source.length : end + 1
}

// The offset after the number, `true`, `false`, or `null` at `at`.
function endOfLiteral(source: string, at: number): number {
  let end = at + 1
  for (let code = source.charCodeAt(end); !(code === COMMA || isClose(code) || isSpace(code) || Number.isNaN(code)); code = source.charCodeAt(end)) end++

  return end
}

// Every opening bracket in source order, each with the bracket that closes it.
class Brackets {
  #opens = new Int32Array(1 << 12)
  #closes = new Int32Array(1 << 12)
  #count = 0

  constructor(source: string) {
    const pending: Array<number> = []
    for (let at = 0; at < source.length; at++) {
      const code = source.charCodeAt(at)
      if (code === QUOTE) at = endOfString(source, at) - 1
      if (isOpen(code)) pending.push(this.#open(at))
      if (isClose(code)) {
        const opened = pending.pop()
        if (opened !== undefined) this.#closes[opened] = at
      }
    }
  }

  #open(at: number): number {
    if (this.#count === this.#opens.length) this.#grow()
    this.#opens[this.#count] = at

    return this.#count++
  }

  #grow(): void {
    const opens = new Int32Array(this.#count * 2)
    const closes = new Int32Array(this.#count * 2)
    opens.set(this.#opens)
    closes.set(this.#closes)
    this.#opens = opens
    this.#closes = closes
  }

  // The offset of the bracket that closes the one at `open`, found by binary search.
  closeOf(open: number): number {
    let low = 0
    let high = this.#count - 1
    while (low < high) {
      const middle = (low + high) >> 1
      const isBefore = (this.#opens[middle] ?? 0) < open
      low = isBefore ? middle + 1 : low
      high = isBefore ? high : middle
    }

    return this.#closes[low] ?? 0
  }
}

// A key can spell `$ref` with escapes, such as `"\u0024ref"`. The literal search misses those.
const escapedRefKey = /\\u00(?:24|72|65|66)/i
// One string of the document, with the colon after it when it is a key whose value is a string.
const stringToken = /"(?:[^"\\]|\\.)*"(\s*:\s*(?="))?/g

// Where the string value of each `$ref` key starts, with every key decoded. Reads each string of the document, so it
// only runs for a document that holds an escape of a letter of `$ref`.
function* decodedRefValues(source: string): Generator<number> {
  for (const match of source.matchAll(stringToken)) {
    if (match[1] === undefined) continue
    const key = match[0].slice(0, -match[1].length)
    if (JSON.parse(key) === '$ref') yield match.index + match[0].length
  }
}

/**
 * Maps JSON pointers and `$ref` values to ranges in a source that is valid JSON.
 *
 * It reads the text itself: one pass pairs the brackets, and a pointer then reads only the objects and
 * arrays on its way. The event parser of `js-yaml` takes about five times as long on a large document.
 */
export class JsonLocator implements Locator {
  readonly #source: string
  readonly #collections = new Map<number, Children>()
  #brackets: Brackets | undefined
  #refs: Map<string, SourceRange> | undefined

  constructor(source: string) {
    this.#source = source
  }

  find(pointer: string): SourceRange | undefined {
    let at = skipSpace(this.#source, 0)
    let range: SourceRange | undefined
    for (const token of pointer.replace(/^#/, '').split('/').slice(1).map(unescapePointerToken)) {
      if (!isOpen(this.#source.charCodeAt(at))) return undefined
      const { keys, items } = memo(this.#collections, at, () => this.#readChildren(at))
      const child = keys.get(token) ?? items[Number(token)]
      if (!child) return undefined
      ;({ at, range } = child)
    }

    return range
  }

  findRef(ref: string): SourceRange | undefined {
    this.#refs ??= this.#indexRefs()

    return this.#refs.get(ref)
  }

  // Every `$ref` with a string value, mapped to the range of its first occurrence.
  #indexRefs(): Map<string, SourceRange> {
    const source = this.#source
    const refs = new Map<string, SourceRange>()
    for (const start of escapedRefKey.test(source) ? decodedRefValues(source) : this.#literalRefValues()) {
      const range = { start, end: endOfString(source, start) }
      const text = JSON.parse(source.slice(range.start, range.end)) as string
      if (!refs.has(text)) refs.set(text, range)
    }

    return refs
  }

  // Where the string value of each literal `"$ref"` key starts.
  *#literalRefValues(): Generator<number> {
    const source = this.#source
    for (let at = source.indexOf(refKey); at !== -1; at = source.indexOf(refKey, at + refKey.length)) {
      const start = this.#refValue(at)
      if (start !== undefined) yield start
    }
  }

  // The start of the string value after the `"$ref"` at `at`, when that text is a key and not the end of a longer string.
  #refValue(at: number): number | undefined {
    const source = this.#source
    if (isEscaped(source, at)) return undefined
    const colon = skipSpace(source, at + refKey.length)
    if (source[colon] !== ':') return undefined
    const start = skipSpace(source, colon + 1)

    return source.charCodeAt(start) === QUOTE ? start : undefined
  }

  #endOfValue(at: number): number {
    const code = this.#source.charCodeAt(at)
    if (code === QUOTE) return endOfString(this.#source, at)
    if (!isOpen(code)) return endOfLiteral(this.#source, at)
    this.#brackets ??= new Brackets(this.#source)

    return this.#brackets.closeOf(at) + 1
  }

  #readChildren(collection: number): Children {
    const source = this.#source
    const isObject = source.charCodeAt(collection) === OPEN_BRACE
    const children: Children = { keys: new Map(), items: [] }
    let at = skipSpace(source, collection + 1)
    while (at < source.length && !isClose(source.charCodeAt(at))) {
      at = skipSpace(source, isObject ? this.#readMember({ at, children }) : this.#readItem({ at, children }))
      if (source.charCodeAt(at) === COMMA) at = skipSpace(source, at + 1)
    }

    return children
  }

  // Both return the offset after the value they read. A key that comes twice keeps its first place, as in YAML.
  #readMember({ at, children: { keys } }: { at: number; children: Children }): number {
    const source = this.#source
    const end = endOfString(source, at)
    const key = JSON.parse(source.slice(at, end)) as string
    const value = skipSpace(source, skipSpace(source, end) + 1)
    if (!keys.has(key)) keys.set(key, { at: value, range: { start: at, end } })

    return this.#endOfValue(value)
  }

  #readItem({ at, children: { items } }: { at: number; children: Children }): number {
    const end = this.#endOfValue(at)
    items.push({ at, range: { start: at, end } })

    return end
  }
}
