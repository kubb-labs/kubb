import { memo, unescapePointerToken } from '@internals/utils'
import { type Diagnostic, Diagnostics } from '@kubb/kit'
import type { ast } from '@kubb/kit'
import type { ParseFn } from './emit/parseSchema.ts'
import { isReference } from './oas.ts'
import type { Document, SchemaObject } from './types.ts'

/**
 * The `$ref` service bound to one document: pointer resolution and resolved-node parsing, each
 * with its own instance-scoped memoization.
 *
 * @example
 * ```ts
 * const refs = createRefs(document)
 * refs.resolve<SchemaObject>('#/components/schemas/Pet')
 * refs.resolve<SchemaObject>('#/components/schemas/Pet', { report: false })
 * refs.resolveNode('#/components/schemas/Pet', parseSchema)
 * refs.deref<ResponseObject>(operation.schema.responses?.['200'])
 * refs.derefKeepingRef(parameter)
 * ```
 */
export class Refs {
  readonly #document: Document
  readonly #pointerCache = new Map<string, unknown>()
  readonly #resolvedNodeCache = memo.create<string, ast.SchemaNode | null>()
  readonly #mergedNodeCache = memo.create<string, ast.SchemaNode>()
  readonly #resolvingRefs = new Set<string>()

  constructor(document: Document) {
    this.#document = document
  }

  // `found` is true for a falsy target too, such as a boolean `false` schema.
  #walkPointer<T>($ref: string): { applicable: boolean; found: boolean; value: T | null } {
    const trimmed = $ref.trim()
    if (trimmed === '' || !trimmed.startsWith('#')) {
      return { applicable: false, found: false, value: null }
    }
    const pointer = trimmed.substring(1)

    if (this.#pointerCache.has(pointer)) {
      return { applicable: true, found: true, value: this.#pointerCache.get(pointer) as T }
    }

    // Split before decoding so an encoded `%2F` stays inside its token, then unescape `~1` and `~0` (RFC 6901).
    let current: unknown
    try {
      current = pointer
        .split('/')
        .filter(Boolean)
        .map((token) => unescapePointerToken(globalThis.decodeURIComponent(token)))
        .reduce(
          (obj: unknown, key: string) => (obj != null && Object.hasOwn(obj, key) ? (obj as Record<string, unknown>)[key] : undefined),
          this.#document as unknown,
        )
    } catch {
      // A malformed `%` escape cannot name a node, so it reports as an unresolved ref.
      current = undefined
    }

    if (current === undefined) {
      return { applicable: true, found: false, value: null }
    }
    this.#pointerCache.set(pointer, current)

    return { applicable: true, found: true, value: current as T }
  }

  /**
   * Resolves a local `#/...` JSON pointer. Returns `null` for an empty, non-local or missing ref.
   * A target that exists is returned as is, even when it is falsy, such as a boolean `false` schema.
   * `report: true` (default) reports a `refNotFound` diagnostic into the active build (or throws
   * outside one) when the pointer cannot be resolved. `report: false` resolves to `null` silently,
   * for a speculative lookup where a missing ref is not an error.
   */
  resolve<T = unknown>(refPath: string, options?: { report?: boolean }): T | null {
    const { applicable, found, value } = this.#walkPointer<T>(refPath)
    if (!applicable || found || options?.report === false) return value

    const diagnostic: Diagnostic = {
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Could not find a definition for ${refPath}.`,
      help: 'Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.',
      location: { kind: 'schema', pointer: refPath, ref: refPath },
    }
    if (!Diagnostics.report(diagnostic)) {
      throw new Diagnostics.Error(diagnostic)
    }
    return null
  }

  /**
   * Resolves a `$ref` to its parsed node via `parse`, guarding against cycles and memoizing per
   * instance. Returns `null` when the ref is currently being resolved (a cycle) or cannot be
   * resolved (e.g. a minimal document in a unit test). An error from `parse` is thrown, so a bug
   * in a converter is not mistaken for a missing ref.
   */
  resolveNode(refPath: string, parse: ParseFn): ast.SchemaNode | null {
    if (this.#resolvingRefs.has(refPath)) return null

    return memo(this.#resolvedNodeCache, refPath, () => {
      let referenced: SchemaObject | null
      try {
        referenced = this.resolve<SchemaObject>(refPath)
      } catch (error) {
        // A missing ref outside a build is `null`; any other error is a real failure.
        if (Diagnostics.isError(error) && error.diagnostic.code === Diagnostics.code.refNotFound) return null
        throw error
      }
      if (referenced === null) return null
      return this.#parseResolving(refPath, () => parse({ schema: referenced }))
    })
  }

  /**
   * Parses a schema built from the target of `refPath`, such as the target with the keywords next to a
   * `$ref` merged in, once per `key`. Like `resolveNode`, it marks `refPath` as resolving while `parse`
   * runs, so a `$ref` back to it resolves as a cycle, and returns `null` when `refPath` already is.
   */
  resolveMergedNode(refPath: string, key: string, parse: () => ast.SchemaNode): ast.SchemaNode | null {
    if (this.#resolvingRefs.has(refPath)) return null

    return memo(this.#mergedNodeCache, key, () => this.#parseResolving(refPath, parse))
  }

  #parseResolving<T>(refPath: string, parse: () => T): T {
    this.#resolvingRefs.add(refPath)
    try {
      return parse()
    } finally {
      this.#resolvingRefs.delete(refPath)
    }
  }

  /**
   * Resolves a `$ref` value without mutating anything: when `value` holds a `$ref`, returns the
   * target, following a chain of refs to its end. Returns `null` when the value is empty, cannot be
   * resolved, or the chain loops. A non-`$ref` value is returned as-is.
   */
  deref<T = unknown>(value: unknown): T | null {
    const seen = new Set<string>()
    let current = value
    while (isReference(current)) {
      if (seen.has(current.$ref)) return null
      seen.add(current.$ref)
      current = this.resolve(current.$ref)
    }

    return current ? (current as T) : null
  }

  /**
   * Resolves a `$ref` object but keeps the `$ref` field on the result; other values pass through.
   */
  derefKeepingRef<T = unknown>(value?: T): T {
    if (isReference(value)) {
      return { ...value, ...this.resolve(value.$ref), $ref: value.$ref }
    }

    return value as T
  }
}

/**
 * Creates the `$ref` resolution service for one document. One pointer walk backs every method.
 */
export function createRefs(document: Document): Refs {
  return new Refs(document)
}
