import { BoundedMap, defined, memo, unescapePointerToken } from '@internals/utils'
import type { Adapter, SourceRange } from '@kubb/core'
import { COLLECTION_STYLE, CORE_SCHEMA, EVENT_ID, load, parseEvents, SCALAR_STYLE } from 'js-yaml'
import type { Event } from 'js-yaml'
import { JsonLocator } from './json-locator.ts'
import type { Locator } from './json-locator.ts'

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
  #last: { source: string; locator: Locator | undefined } | undefined
  #lastUsed = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  static #createStore() {
    return new BoundedMap<string, Locator | undefined>(8)
  }

  get({ source, compute }: { source: string; compute: () => Locator | undefined }): Locator | undefined {
    // The loaded text and the text read for a report are equal but not the same string, and comparing two large specs
    // takes milliseconds. The last string asked for is kept, so the next call with it matches without a comparison.
    const locator = this.#last?.source === source ? this.#last.locator : memo(this.#indexes, source, compute)
    this.#last = { source, locator }
    this.#keep()
    return locator
  }

  set({ source, locator }: { source: string; locator: Locator }): void {
    this.#indexes.set(source, locator)
    this.#last = undefined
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
    if (remaining > 0) {
      this.#schedule(remaining)
      return
    }
    this.#indexes = IndexCache.#createStore()
    this.#last = undefined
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

  for (let at = 0, last = 0; at < events.length; last = Math.max(last, defined(starts[at]), defined(ends[at])), at++) {
    const event = defined(events[at])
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

type SourceLocatorOptions = { index: EventIndex; source: string }

class SourceLocator implements Locator {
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
      if (!refs.has(text)) refs.set(text, { start: defined(this.#starts[at + 1]), end: defined(this.#ends[at + 1]) })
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
    const frame = frames[top]
    const isKey = frame === 0
    if (frame !== undefined && frame >= 0) frames[top] = 1 - frame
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
      const parsed: unknown = JSON.parse(text)
      return typeof parsed === 'string' ? parsed : String(parsed)
    } catch {
      return String(load(text, { schema: CORE_SCHEMA }))
    }
  }

  #readNode(at: number): SourceRange & { next: number } {
    const starts = this.#starts
    if (!this.#isCollection(at)) return { start: defined(starts[at]), end: defined(this.#ends[at]), next: at + 1 }
    let next = at + 1
    let end = defined(starts[at])
    while (this.#types[next] !== EVENT_ID.POP) ({ end, next } = this.#readNode(next))
    // A flow collection ends at its closing bracket, which no event marks, after any commas and comments.
    if (this.#styles[at] === COLLECTION_STYLE.FLOW) {
      flowGap.lastIndex = end
      flowGap.exec(this.#source)
      end = flowGap.lastIndex + 1
    }
    return { start: defined(starts[at]), end, next: next + 1 }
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
      if (key !== undefined && text !== undefined && !keys.has(text)) {
        keys.set(text, { index: at, range: { start: defined(this.#starts[key]), end: defined(this.#ends[key]) } })
      }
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

// YAML flow syntax also starts with a bracket, so only a source that parses as JSON is read as JSON.
function isJson(source: string): boolean {
  if (!/^\s*[[{]/.test(source)) return false
  try {
    JSON.parse(source)
    return true
  } catch {
    return false
  }
}

function parse(source: string): Locator | undefined {
  if (isJson(source)) return new JsonLocator(source)
  try {
    return createSourceLocator({ index: indexEvents(parseEvents(source, { maxDepth: Number.POSITIVE_INFINITY })), source })
  } catch {
    // Text that is not YAML has no locations.
    return undefined
  }
}

/**
 * Keeps the event index of a source the adapter already parsed, so `locate` does not parse it again.
 */
export function rememberEvents({ source, events }: { source: string; events: ReadonlyArray<Event> }): void {
  indexes.set({ source, locator: createSourceLocator({ index: indexEvents(events), source }) })
}

/**
 * Marks a source the adapter already parsed as JSON, so `locate` reads it as JSON without parsing it again.
 */
export function rememberJson(source: string): void {
  indexes.set({ source, locator: new JsonLocator(source) })
}

// The adapter merges `oneOf` or `anyOf` next to `properties` into an `allOf` the spec does not have, so its
// pointers can step through `/allOf/<n>`. Without those steps the pointer names the key the user wrote.
const withoutAllOf = (pointer: string) => pointer.replace(/\/allOf\/\d+(?=\/|$)/g, '')

/**
 * Maps OpenAPI JSON pointers and unresolved references to ranges in YAML or JSON source. JSON is read by `JsonLocator`,
 * which is about five times faster than the YAML events on a large document. A pointer through an `allOf`
 * the spec does not have falls back to the same pointer without its `allOf` steps. The indexes of the last few
 * sources are reused until they go unused for `INDEX_IDLE_MS`.
 */
export const locate: NonNullable<Adapter['locate']> = (source, location) => {
  if (!('pointer' in location)) return undefined
  const locator = indexes.get({ source, compute: () => parse(source) })
  if (!locator) return undefined

  const ref = 'ref' in location ? location.ref : undefined
  const flattened = withoutAllOf(location.pointer)
  return locator.find(location.pointer) ?? (flattened === location.pointer ? undefined : locator.find(flattened)) ?? (ref ? locator.findRef(ref) : undefined)
}
