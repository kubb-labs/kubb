import { memo, unescapePointerToken } from '@internals/utils'
import type { Adapter, SourceRange } from '@kubb/core'
import { COLLECTION_STYLE, CORE_SCHEMA, EVENT_ID, load, parseEvents, SCALAR_STYLE } from 'js-yaml'
import type { Event } from 'js-yaml'

type Child = { index: number; range: SourceRange }

// One entry per event in typed arrays: an event object per value takes ten times the memory.
type EventIndex = {
  types: Uint8Array
  styles: Uint8Array
  starts: Int32Array
  ends: Int32Array
  collections: Map<number, { keys: Map<string, Child>; items: Array<Child> }>
  refs?: Map<string, SourceRange>
}

const flowGap = /(?:[\s,]|#[^\n]*)*/y

/**
 * How long the indexes of the last sources stay in memory after their last use, in milliseconds.
 */
export const INDEX_IDLE_MS = 60_000

// Shared schema detection parses every spec before the builds report, so the last few indexes are kept. They are
// dropped after `INDEX_IDLE_MS` unused, so a long-lived host does not hold a large spec.
class IndexCache {
  #indexes = IndexCache.#createStore()
  #lastUsed = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  static #createStore() {
    return memo.create<string, EventIndex | undefined>({ max: 8 })
  }

  get({ source, compute }: { source: string; compute: () => EventIndex | undefined }): EventIndex | undefined {
    const index = memo(this.#indexes, source, compute)
    this.#keep()
    return index
  }

  set({ source, index }: { source: string; index: EventIndex }): void {
    this.#indexes.set(source, index)
    this.#keep()
  }

  // Cheap on every call: one timer runs, and it schedules itself again for the time that is left.
  #keep(): void {
    this.#lastUsed = Date.now()
    if (!this.#timer) this.#schedule(INDEX_IDLE_MS)
  }

  #schedule(ms: number): void {
    this.#timer = setTimeout(this.#dropWhenIdle, ms)
    // The timer must not keep a finished CLI run alive.
    this.#timer.unref?.()
  }

  readonly #dropWhenIdle = (): void => {
    const remaining = this.#lastUsed + INDEX_IDLE_MS - Date.now()
    if (remaining > 0) return this.#schedule(remaining)
    this.#indexes = IndexCache.#createStore()
    this.#timer = undefined
  }
}

function createIndexCache(): IndexCache {
  return new IndexCache()
}

const indexes = createIndexCache()

// A plain `1.50` or `~` is a number or null to `js-yaml`, so the document, and the pointer, spell it `1.5` or `null`.
function toKeyText(text: string): string {
  if (!/^[-+.~\d]|^(?:null|true|false)$/i.test(text)) return text
  try {
    const value = load(text, { schema: CORE_SCHEMA })
    return value === null || typeof value === 'number' || typeof value === 'boolean' ? String(value) : text
  } catch {
    return text
  }
}

function indexEvents(events: ReadonlyArray<Event>): EventIndex {
  const types = new Uint8Array(events.length)
  const styles = new Uint8Array(events.length)
  const starts = new Int32Array(events.length)
  const ends = new Int32Array(events.length)

  for (let at = 0, last = 0; at < events.length; last = Math.max(last, starts[at]!, ends[at]!), at++) {
    const event = events[at]!
    types[at] = event.type
    if (event.type === EVENT_ID.SCALAR) {
      // Quotes sit outside the offsets of a scalar's value. An empty value has none, so it sits where the node before it ended.
      const quote = event.style === SCALAR_STYLE.SINGLE_QUOTED || event.style === SCALAR_STYLE.DOUBLE_QUOTED ? 1 : 0
      const empty = event.valueStart < 0
      styles[at] = event.style
      starts[at] = empty ? last : event.valueStart - quote
      ends[at] = empty ? last : event.valueEnd + quote
    }
    if (event.type === EVENT_ID.ALIAS) {
      starts[at] = event.anchorStart - 1
      ends[at] = event.anchorEnd
    }
    if (event.type === EVENT_ID.MAPPING || event.type === EVENT_ID.SEQUENCE) {
      styles[at] = event.style
      starts[at] = event.start
    }
  }
  return { types, styles, starts, ends, collections: new Map() }
}

const QUOTE = 34
const COMMA = 44
const COLON = 58
const OPEN_BRACKET = 91
const BACKSLASH = 92
const CLOSE_BRACKET = 93
const OPEN_BRACE = 123
const CLOSE_BRACE = 125

const jsonLiteral = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y

function grown<TArray extends Uint8Array | Int32Array>({ from, to }: { from: TArray; to: TArray }): TArray {
  to.set(from)
  return to
}

/**
 * Builds the index of `indexEvents` straight from plain JSON, which `js-yaml` reads several times slower on a
 * large spec. Returns `undefined` for any other text, so `js-yaml` reads it.
 */
function indexJson(source: string): EventIndex | undefined {
  let types = new Uint8Array(1024)
  let styles = new Uint8Array(1024)
  let starts = new Int32Array(1024)
  let ends = new Int32Array(1024)
  let count = 0
  let at = 0

  const push = (type: number, style = 0, start = 0, end = 0): void => {
    if (count === types.length) {
      types = grown({ from: types, to: new Uint8Array(count * 2) })
      styles = grown({ from: styles, to: new Uint8Array(count * 2) })
      starts = grown({ from: starts, to: new Int32Array(count * 2) })
      ends = grown({ from: ends, to: new Int32Array(count * 2) })
    }
    types[count] = type
    styles[count] = style
    starts[count] = start
    ends[count++] = end
  }

  // The code of the next character that is not a space, tab or line break. `NaN` at the end of the text.
  const peek = (): number => {
    while (true) {
      const code = source.charCodeAt(at)
      if (code !== 32 && code !== 9 && code !== 10 && code !== 13) return code
      at++
    }
  }

  const readString = (): boolean => {
    let end = at
    while (true) {
      end = source.indexOf('"', end + 1)
      if (end < 0) return false
      let escapes = 0
      while (source.charCodeAt(end - 1 - escapes) === BACKSLASH) escapes++
      // A quote after an odd number of backslashes is part of the string.
      if (escapes % 2 === 0) break
    }
    push(EVENT_ID.SCALAR, SCALAR_STYLE.DOUBLE_QUOTED, at, end + 1)
    at = end + 1
    return true
  }

  const readLiteral = (): boolean => {
    jsonLiteral.lastIndex = at
    if (!jsonLiteral.test(source)) return false
    push(EVENT_ID.SCALAR, SCALAR_STYLE.PLAIN, at, jsonLiteral.lastIndex)
    at = jsonLiteral.lastIndex
    return true
  }

  const readKey = (): boolean => {
    if (peek() !== QUOTE || !readString() || peek() !== COLON) return false
    at++
    return true
  }

  const closeCollection = (): boolean => {
    at++
    push(EVENT_ID.POP)
    return true
  }

  // A mapping entry is a key, a colon and a value. A sequence item is only a value.
  const readItem = (isMapping: boolean): boolean => (!isMapping || readKey()) && readValue()

  const readCollection = (isMapping: boolean): boolean => {
    const close = isMapping ? CLOSE_BRACE : CLOSE_BRACKET
    push(isMapping ? EVENT_ID.MAPPING : EVENT_ID.SEQUENCE, COLLECTION_STYLE.FLOW, at++)
    if (peek() === close) return closeCollection()
    while (readItem(isMapping)) {
      const next = peek()
      if (next === close) return closeCollection()
      if (next !== COMMA) return false
      at++
    }
    return false
  }

  const readValue = (): boolean => {
    const code = peek()
    if (code === QUOTE) return readString()
    if (code === OPEN_BRACE || code === OPEN_BRACKET) return readCollection(code === OPEN_BRACE)
    return readLiteral()
  }

  push(EVENT_ID.DOCUMENT)
  const first = peek()
  if (first !== OPEN_BRACE && first !== OPEN_BRACKET) return undefined
  if (!readValue() || !Number.isNaN(peek())) return undefined
  push(EVENT_ID.POP)

  return { types: types.slice(0, count), styles: styles.slice(0, count), starts: starts.slice(0, count), ends: ends.slice(0, count), collections: new Map() }
}

type SourceLocatorOptions = { index: EventIndex; source: string }

class SourceLocator {
  readonly #index: EventIndex
  readonly #source: string
  readonly #types: Uint8Array
  readonly #styles: Uint8Array
  readonly #starts: Int32Array
  readonly #ends: Int32Array

  constructor({ index, source }: SourceLocatorOptions) {
    this.#index = index
    this.#source = source
    this.#types = index.types
    this.#styles = index.styles
    this.#starts = index.starts
    this.#ends = index.ends
  }

  find(pointer: string): SourceRange | undefined {
    // The first event opens the document, the second is its root.
    return this.#walk({ at: 1, tokens: pointer.replace(/^#/, '').split('/').slice(1).map(unescapePointerToken), range: undefined })
  }

  findRef(ref: string): SourceRange | undefined {
    this.#index.refs ??= this.#indexRefs()
    return this.#index.refs.get(ref)
  }

  // Every `$ref` value in the document, mapped to the range of its first occurrence.
  #indexRefs(): Map<string, SourceRange> {
    const types = this.#types
    const refs = new Map<string, SourceRange>()
    // -1 in a sequence. In a mapping, 0 before a key and 1 before its value.
    const frames: Array<number> = []
    for (let at = 1; at + 1 < types.length; at++) {
      if (!this.#stepFrames({ frames, at }) || !this.#isRefKey(at)) continue
      const text = this.#readText(at + 1)
      if (!refs.has(text)) refs.set(text, { start: this.#starts[at + 1]!, end: this.#ends[at + 1]! })
    }
    return refs
  }

  // Moves `frames` past the event at `at`, and tells whether that event is a mapping key.
  #stepFrames({ frames, at }: { frames: Array<number>; at: number }): boolean {
    if (this.#types[at] === EVENT_ID.POP) {
      frames.pop()
      return false
    }
    const top = frames.length - 1
    const isKey = frames[top] === 0
    if (frames[top]! >= 0) frames[top] = 1 - frames[top]!
    if (this.#isCollection(at)) frames.push(this.#types[at] === EVENT_ID.MAPPING ? 0 : -1)
    return isKey
  }

  // A `$ref` key followed by its scalar value.
  #isRefKey(at: number): boolean {
    return this.#types[at] === EVENT_ID.SCALAR && this.#types[at + 1] === EVENT_ID.SCALAR && this.#readText(at) === '$ref'
  }

  #isCollection(at: number): boolean {
    return this.#types[at] === EVENT_ID.MAPPING || this.#types[at] === EVENT_ID.SEQUENCE
  }

  #readText(at: number): string {
    const styles = this.#styles
    const text = this.#source.slice(this.#starts[at], this.#ends[at])
    if (styles[at] === SCALAR_STYLE.SINGLE_QUOTED) return text.slice(1, -1).replaceAll("''", "'")
    if (styles[at] !== SCALAR_STYLE.DOUBLE_QUOTED) return text
    try {
      return JSON.parse(text) as string
    } catch {
      return String(load(text, { schema: CORE_SCHEMA }))
    }
  }

  #readNode(at: number): SourceRange & { next: number } {
    const starts = this.#starts
    if (!this.#isCollection(at)) return { start: starts[at]!, end: this.#ends[at]!, next: at + 1 }
    let next = at + 1
    let end = starts[at]!
    while (this.#types[next] !== EVENT_ID.POP) ({ end, next } = this.#readNode(next))
    // A flow collection ends at its closing bracket, which no event marks, after any commas and comments.
    if (this.#styles[at] === COLLECTION_STYLE.FLOW) {
      flowGap.lastIndex = end
      flowGap.exec(this.#source)
      end = flowGap.lastIndex + 1
    }
    return { start: starts[at]!, end, next: next + 1 }
  }

  #readChildren(collection: number): { keys: Map<string, Child>; items: Array<Child> } {
    const types = this.#types
    const keys = new Map<string, Child>()
    const items: Array<Child> = []
    const isMapping = types[collection] === EVENT_ID.MAPPING
    for (let at = collection + 1; types[at] !== EVENT_ID.POP;) {
      const key = isMapping ? at : undefined
      if (key !== undefined) at = this.#readNode(at).next
      const { start, end, next } = this.#readNode(at)
      if (key === undefined) items.push({ index: at, range: { start, end } })
      const text = key !== undefined ? this.#readKey(key) : undefined
      if (text !== undefined && !keys.has(text)) keys.set(text, { index: at, range: { start: this.#starts[key!]!, end: this.#ends[key!]! } })
      at = next
    }
    return { keys, items }
  }

  #readKey(key: number): string | undefined {
    if (this.#types[key] !== EVENT_ID.SCALAR) return undefined
    const raw = this.#readText(key)
    return this.#styles[key] === SCALAR_STYLE.PLAIN ? toKeyText(raw) : raw
  }

  // Follows `tokens` from the collection at `at`. The range is the last key or item it reached.
  #walk({ at, tokens: [token, ...rest], range }: { at: number; tokens: Array<string>; range: SourceRange | undefined }): SourceRange | undefined {
    if (token === undefined) return range
    if (!this.#isCollection(at)) return undefined
    const { keys, items } = memo(this.#index.collections, at, () => this.#readChildren(at))
    const child = keys.get(token) ?? items[Number(token)]
    return child ? this.#walk({ at: child.index, tokens: rest, range: child.range }) : undefined
  }
}

function createSourceLocator(options: SourceLocatorOptions): SourceLocator {
  return new SourceLocator(options)
}

function parse(source: string): EventIndex | undefined {
  try {
    return indexJson(source) ?? indexEvents(parseEvents(source, { maxDepth: Number.POSITIVE_INFINITY }))
  } catch {
    // Text that is not YAML has no locations.
    return undefined
  }
}

/**
 * Keeps the event index of a source the adapter already parsed, so `locate` does not parse it again.
 */
export function rememberEvents({ source, events }: { source: string; events: ReadonlyArray<Event> }): void {
  indexes.set({ source, index: indexEvents(events) })
}

// The adapter merges `oneOf` or `anyOf` next to `properties` into an `allOf` the spec does not have, so its
// pointers can step through `/allOf/<n>`. Without those steps the pointer names the key the user wrote.
const withoutAllOf = (pointer: string) => pointer.replace(/\/allOf\/\d+(?=\/|$)/g, '')

/**
 * Maps OpenAPI JSON pointers and unresolved references to ranges in YAML or JSON source. A pointer through an `allOf`
 * the spec does not have falls back to the same pointer without its `allOf` steps. The indexes of the last few
 * sources are reused until they go unused for `INDEX_IDLE_MS`.
 */
export const locate: NonNullable<Adapter['locate']> = (source, location) => {
  if (!('pointer' in location)) return undefined
  const index = indexes.get({ source, compute: () => parse(source) })
  if (!index) return undefined

  const locator = createSourceLocator({ index, source })
  const ref = 'ref' in location ? location.ref : undefined
  const flattened = withoutAllOf(location.pointer)
  return locator.find(location.pointer) ?? (flattened === location.pointer ? undefined : locator.find(flattened)) ?? (ref ? locator.findRef(ref) : undefined)
}
