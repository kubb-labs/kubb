import { isObject, memo, readPointer } from '@internals/utils'
import { type Diagnostic, Diagnostics, type ast } from '@kubb/kit'
import type { ParseFn } from './convert-context.ts'
import { isReference } from '../schema/schema-checks.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

/**
 * The document a `$ref` points into, and where it keeps its named schemas.
 */
// How many targets are parsed inside one another before the rest of the chain is parsed deepest first.
const MAX_NESTED_REFS = 64

// Their values are data, not schemas.
const DATA_KEYS: ReadonlySet<string> = new Set(['example', 'examples', 'default', 'enum', 'const'])

export type RefsOptions = {
  document: Record<string, unknown>
  /**
   * The start of a `$ref` to a named schema. OpenAPI uses `#/components/schemas/`.
   *
   * @default '#/$defs/'
   */
  schemaPrefix?: string | undefined
}

/**
 * The `$ref` service bound to one document: pointer resolution and resolved-node parsing, each
 * with its own instance-scoped memoization.
 *
 * @example
 * ```ts
 * const refs = createRefs({ document, schemaPrefix: '#/components/schemas/' })
 * refs.resolve<SchemaObject>('#/components/schemas/Pet')
 * refs.resolve<SchemaObject>('#/components/schemas/Pet', { report: false })
 * refs.resolveNode('#/components/schemas/Pet', parseSchema)
 * refs.deref<ResponseObject>(operation.schema.responses?.['200'])
 * refs.derefKeepingRef(parameter)
 * ```
 */
export class Refs {
  readonly schemaPrefix: string
  readonly #document: Record<string, unknown>
  readonly #targets = new Map<string, unknown>()
  readonly #resolvedNodeCache = new Map<string, ast.SchemaNode | undefined>()
  readonly #mergedNodeCache = new Map<string, ast.SchemaNode>()
  readonly #resolvingRefs = new Set<string>()
  #depth = 0

  constructor({ document, schemaPrefix = '#/$defs/' }: RefsOptions) {
    this.#document = document
    this.schemaPrefix = schemaPrefix
  }

  /**
   * Resolves a local `#/...` JSON pointer. Returns `undefined` for an empty, non-local or missing ref.
   * A target that exists is returned as is, even when it is falsy, such as a boolean `false` schema or the value `null`.
   * `report: true` (default) reports a `refNotFound` diagnostic into the active build (or throws
   * outside one) when the pointer cannot be resolved. `report: false` resolves to `undefined` silently,
   * for a speculative lookup where a missing ref is not an error.
   */
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- The caller names the type of the target.
  resolve<T = unknown>(refPath: string, options?: { report?: boolean | undefined }): T | undefined {
    const pointer = refPath.trim()
    if (!pointer.startsWith('#')) return undefined
    const value = memo(this.#targets, pointer, () => readPointer(this.#document, pointer))
    if (value !== undefined) return value as T
    if (options?.report === false) return undefined

    const diagnostic: Diagnostic = {
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Could not find a definition for ${refPath}.`,
      help: `Add the schema under \`${this.schemaPrefix.slice(2, -1).replaceAll('/', '.')}\`, or fix the \`$ref\`. Run \`kubb validate\` to check the spec.`,
      location: { kind: 'schema', pointer: refPath, ref: refPath },
    }
    if (!Diagnostics.report(diagnostic)) {
      throw new Diagnostics.Error(diagnostic)
    }
    return undefined
  }

  /**
   * Resolves a `$ref` to its parsed node via `parse`, guarding against cycles and memoizing per
   * instance. Returns `undefined` when the ref is currently being resolved (a cycle) or cannot be
   * resolved (e.g. a minimal document in a unit test). An error from `parse` is thrown, so a bug
   * in a converter is not mistaken for a missing ref.
   */
  resolveNode(refPath: string, parse: ParseFn): ast.SchemaNode | undefined {
    if (this.#resolvingRefs.has(refPath)) return undefined
    if (this.#depth >= MAX_NESTED_REFS && !this.#resolvedNodeCache.has(refPath)) this.#resolveChain(refPath, parse)

    return memo(this.#resolvedNodeCache, refPath, () => this.#parseTarget(refPath, parse))
  }

  #parseTarget(refPath: string, parse: ParseFn): ast.SchemaNode | undefined {
    let referenced: SchemaObject | null | undefined
    try {
      referenced = this.resolve<SchemaObject | null>(refPath)
    } catch (error) {
      // A missing ref outside a build is no node; any other error is a real failure.
      if (Diagnostics.isError(error) && error.diagnostic.code === Diagnostics.code.refNotFound) return undefined
      throw error
    }
    // A target that is the value `null` is no schema either.
    if (referenced == null) return undefined
    const schema = referenced
    return this.#parseResolving(refPath, () => parse({ schema }))
  }

  /**
   * Parses the targets that `start` reaches, the deepest first, so parsing `start` finds each of them in the cache.
   * A ref whose target holds a ref is parsed inside the parse of that target, so a long chain of refs would
   * otherwise overflow the call stack. A target on the way down counts as resolving, as it does in a nested
   * parse, so a cycle ends at the same ref.
   */
  #resolveChain(start: string, parse: ParseFn): void {
    const path = [{ ref: start, pending: this.#refsIn(start) }]
    this.#resolvingRefs.add(start)
    try {
      for (let frame = path.at(-1); frame; frame = path.at(-1)) {
        const next = frame.pending.pop()
        if (next === undefined) {
          path.pop()
          this.#resolvingRefs.delete(frame.ref)
          const { ref } = frame
          memo(this.#resolvedNodeCache, ref, () => this.#parseTarget(ref, parse))
          continue
        }
        if (this.#resolvingRefs.has(next) || this.#resolvedNodeCache.has(next)) continue
        this.#resolvingRefs.add(next)
        path.push({ ref: next, pending: this.#refsIn(next) })
      }
    } finally {
      for (const { ref } of path) this.#resolvingRefs.delete(ref)
    }
  }

  // The local refs in the target of `refPath`. Data, such as an example, is not a schema, so it is skipped.
  #refsIn(refPath: string): Array<string> {
    const found: Array<string> = []
    const queue: Array<unknown> = [this.resolve(refPath, { report: false })]
    while (queue.length) {
      const value = queue.pop()
      if (!isObject(value)) continue
      if (isReference(value) && value.$ref.startsWith('#')) found.push(value.$ref)
      for (const [key, child] of Object.entries(value)) {
        if (!DATA_KEYS.has(key) && !key.startsWith('x-')) queue.push(child)
      }
    }
    return found
  }

  /**
   * Parses a schema built from the target of `refPath`, such as the target with the keywords next to a
   * `$ref` merged in, once per `key`. Like `resolveNode`, it marks `refPath` as resolving while `parse`
   * runs, so a `$ref` back to it resolves as a cycle, and returns `undefined` when `refPath` already is.
   */
  resolveMergedNode(refPath: string, key: string, parse: () => ast.SchemaNode): ast.SchemaNode | undefined {
    if (this.#resolvingRefs.has(refPath)) return undefined

    return memo(this.#mergedNodeCache, key, () => this.#parseResolving(refPath, parse))
  }

  #parseResolving<T>(refPath: string, parse: () => T): T {
    this.#resolvingRefs.add(refPath)
    this.#depth++
    try {
      return parse()
    } finally {
      this.#depth--
      this.#resolvingRefs.delete(refPath)
    }
  }

  /**
   * Returns the target of a `$ref` value, following a `$ref` that points at another one, such as a response that is an
   * alias. Returns `undefined` when its refs have no target or form a loop. A value without a `$ref` is returned as is,
   * and so is a target that is falsy, such as the value `null`.
   */
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- The caller names the type of the target.
  deref<T = unknown>(value: unknown): T | undefined {
    const seen = new Set<string>()
    let current = value
    while (isReference(current)) {
      if (seen.has(current.$ref)) return undefined
      seen.add(current.$ref)
      current = this.resolve(current.$ref)
    }

    return current as T | undefined
  }

  /**
   * Merges the target of a `$ref` value into it, and keeps its own `$ref`. Other values pass through.
   */
  derefKeepingRef<T = unknown>(value?: T): T {
    if (isReference(value)) {
      return { ...value, ...this.deref<object>(value), $ref: value.$ref }
    }

    return value as T
  }
}

/**
 * Creates the `$ref` resolution service for one document. One pointer walk backs every method.
 */
export function createRefs(options: RefsOptions): Refs {
  return new Refs(options)
}
