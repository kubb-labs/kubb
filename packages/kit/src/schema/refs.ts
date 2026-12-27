import { isReference, memo, readPointer } from '@internals/utils'
import type { ast } from '@kubb/ast'
import { type Diagnostic, Diagnostics } from '@kubb/core'
import type { ParseSchema } from './schemaRules.ts'
import type { ReferenceObject, SchemaObject } from './types.ts'

/**
 * Follows the `$ref`s of one spec: to the value they point at, and to the node it converts to. Each keeps its results.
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
  readonly #document: unknown
  readonly #pointerCache = new Map<string, unknown>()
  readonly #resolvedNodeCache = memo.create<string, ast.SchemaNode | null>()
  readonly #mergedNodeCache = memo.create<string, ast.SchemaNode>()
  readonly #resolvingRefs = new Set<string>()

  constructor(document: unknown) {
    this.#document = document
  }

  // `found` is true for a falsy target too, such as a boolean `false` schema.
  #walkPointer<T>($ref: string): { applicable: boolean; found: boolean; value: T | null } {
    const trimmed = $ref.trim()
    if (trimmed === '' || !trimmed.startsWith('#')) {
      return { applicable: false, found: false, value: null }
    }
    if (this.#pointerCache.has(trimmed)) {
      return { applicable: true, found: true, value: this.#pointerCache.get(trimmed) as T }
    }

    const current = readPointer(this.#document, trimmed)
    if (current === undefined) {
      return { applicable: true, found: false, value: null }
    }
    this.#pointerCache.set(trimmed, current)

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
  resolveNode(refPath: string, parse: ParseSchema): ast.SchemaNode | null {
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
   * resolved target. Returns `null` when the value is empty, cannot be resolved, or is still a
   * `$ref` after resolving (e.g. a document with no component registry). A non-`$ref` value is
   * returned as-is.
   */
  deref<T = unknown>(value: unknown): T | null {
    if (!isReference(value)) {
      return value ? (value as T) : null
    }

    const resolved = this.resolve<T>(value.$ref)
    return resolved && !isReference(resolved) ? resolved : null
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

  /**
   * Collects the property schemas of all `allOf` members, following each `$ref`, and of the schema around them.
   */
  collectProperties(members: Array<SchemaObject | ReferenceObject>, outerProperties?: Record<string, unknown>): Record<string, unknown> {
    // No prototype, so an own `__proto__` property is copied as a key, not as the prototype.
    const properties: Record<string, unknown> = Object.assign(Object.create(null), outerProperties)
    const visited = new Set<string>()

    const collectFrom = (item: SchemaObject | ReferenceObject | undefined): void => {
      if (!item) return

      if (isReference(item)) {
        const { $ref, ...siblings } = item
        // The target can be another `$ref`, an alias, which `visited` keeps from looping.
        if (!visited.has($ref)) {
          visited.add($ref)
          collectFrom(this.resolve<SchemaObject>($ref, { report: false }) ?? undefined)
        }
        // Keywords next to a `$ref` apply too, and win over the target's.
        collectFrom(siblings as SchemaObject)
        return
      }

      if (item.properties) Object.assign(properties, item.properties)
      if (Array.isArray(item.allOf)) for (const member of item.allOf) collectFrom(member as SchemaObject | ReferenceObject)
    }
    for (const member of members) collectFrom(member)

    return properties
  }
}

/**
 * Creates the `$ref` lookup for one spec. An adapter gets the same through `document`, so this is only for an adapter
 * that names its schemas itself, such as `@kubb/adapter-oas`.
 */
export function createRefs(document: unknown): Refs {
  return new Refs(document)
}
