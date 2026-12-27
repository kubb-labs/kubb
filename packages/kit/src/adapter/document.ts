import { escapePointerToken, isRecord, readPointer } from '@internals/utils'
import { ast } from '@kubb/ast'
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
   * Follows a `#/...` ref, and the refs it leads to. A ref without a target reports `KUBB_REF_NOT_FOUND` and
   * returns `undefined`. Outside a build it throws.
   */
  resolve<TValue = unknown>(ref: string): DocumentTarget<TValue> | undefined
  /**
   * Lists the items of the map at `pointer`, such as `#/channels`. It is empty when the spec has no such map. An item
   * whose `$ref` has no target is reported like in `resolve`, and left out.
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
    const target = this.#find(ref)
    if (target) return target as DocumentTarget<TValue>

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
    const map = this.#find(pointer)
    if (!map || !isRecord(map.value)) return []

    return Object.entries(map.value).flatMap(([key, value]) => {
      const ref = getRef(value)
      const target = ref ? this.resolve<TValue>(ref) : { name: key, pointer: `${map.pointer}/${escapePointerToken(key)}`, value: value as TValue }
      return target ? [{ key, ...target }] : []
    })
  }

  // `parents` holds the refs that led here, so a loop ends without a target.
  #find(ref: string, parents: ReadonlyArray<string> = []): DocumentTarget | undefined {
    if (!ref.startsWith('#') || parents.includes(ref)) return undefined
    const path = [...parents, ref]
    const value = readPointer(this.value, ref)
    const next = getRef(value)
    if (next) return this.#find(next, path)
    if (value !== undefined) return { name: ast.ref.getName(ref), pointer: ref, value }

    // A ref in the middle of the path moves the rest of it, such as a channel that is a `$ref` itself.
    const at = ref.lastIndexOf('/')
    const parent = at > 0 ? this.#find(ref.slice(0, at), path) : undefined
    return parent ? this.#find(`${parent.pointer}${ref.slice(at)}`, path) : undefined
  }
}

export function createDocument<TDocument>(value: TDocument): AdapterDocument<TDocument> {
  return new SpecDocument(value)
}
