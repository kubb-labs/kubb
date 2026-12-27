import { escapePointerToken, isRecord, readPointer, unescapePointerToken } from '@internals/utils'
import { type Diagnostic, Diagnostics } from '@kubb/core'

/**
 * A value in the spec and where it is declared. `name` is the last part of `pointer`.
 */
export type DocumentTarget<TValue = unknown> = { name: string; pointer: string; value: TValue }

/**
 * An item of a map in the spec. `key` is its key in that map. When the item is a `$ref`, the other fields describe its target.
 */
export type DocumentEntry<TValue = unknown> = DocumentTarget<TValue> & { key: string }

/**
 * The spec an adapter reads, with every `$ref` to another file already bundled in.
 */
export type AdapterDocument<TDocument = unknown> = {
  /**
   * The whole spec as data.
   */
  readonly value: TDocument
  /**
   * Follows a `#/...` ref, and the refs it leads to. A ref without a target reports `KUBB_REF_NOT_FOUND` and returns `undefined`.
   */
  resolve<TValue = unknown>(ref: string): DocumentTarget<TValue> | undefined
  /**
   * Lists the items of the map at `pointer`, such as `#/channels`. It is empty when the spec has no such map, and leaves out
   * an item whose `$ref` has no target.
   */
  entries<TValue = unknown>(pointer: string): Array<DocumentEntry<TValue>>
}

function getRef(value: unknown): string | undefined {
  return isRecord(value) && typeof value.$ref === 'string' ? value.$ref : undefined
}

class SpecDocument<TDocument> implements AdapterDocument<TDocument> {
  readonly value: TDocument

  constructor(value: TDocument) {
    this.value = value
  }

  resolve<TValue = unknown>(ref: string): DocumentTarget<TValue> | undefined {
    const seen = new Set<string>()
    for (let pointer: string | undefined = ref; pointer?.startsWith('#') && !seen.has(pointer);) {
      seen.add(pointer)
      const value = readPointer(this.value, pointer)
      if (value === undefined) break
      const next = getRef(value)
      if (!next) return { name: unescapePointerToken(decodeURIComponent(pointer.slice(pointer.lastIndexOf('/') + 1))), pointer, value: value as TValue }
      pointer = next
    }

    const diagnostic: Diagnostic = {
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Could not find a definition for ${ref}.`,
      help: 'Add the definition to the spec, or fix the `$ref`.',
      location: { kind: 'schema', pointer: ref, ref },
    }
    if (!Diagnostics.report(diagnostic)) throw new Diagnostics.Error(diagnostic)
    return undefined
  }

  entries<TValue = unknown>(pointer: string): Array<DocumentEntry<TValue>> {
    const map = readPointer(this.value, pointer)
    if (!isRecord(map)) return []

    return Object.entries(map).flatMap(([key, value]) => {
      const ref = getRef(value)
      const target = ref ? this.resolve<TValue>(ref) : { name: key, pointer: `${pointer}/${escapePointerToken(key)}`, value: value as TValue }
      return target ? [{ key, ...target }] : []
    })
  }
}

export function createDocument<TDocument>(value: TDocument): AdapterDocument<TDocument> {
  return new SpecDocument(value)
}
