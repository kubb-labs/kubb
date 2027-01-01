import { memo, readPointer } from '@internals/utils'
import { type Diagnostic, Diagnostics, type ast } from '@kubb/kit'
import type { ParseFn } from './convert-context.ts'
import { isReference } from '../schema/schema-checks.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

/**
 * The document a `$ref` points into, and where it keeps its named schemas.
 */
export type RefsOptions = {
  document: Record<string, unknown>
  /**
   * The start of a `$ref` to a named schema. OpenAPI uses `#/components/schemas/`.
   *
   * @default '#/$defs/'
   */
  schemaPrefix?: string | undefined
}

// How many targets are parsed inside one another before a parse stops and starts again. See `#parseChain`.
const MAX_NESTED_REFS = 64

type RefTarget = {
  ref: string
  key: string
  cache: Map<string, ast.SchemaNode | undefined>
  parse: () => ast.SchemaNode | undefined
}

/**
 * Stops a parse that nests too deep. `target` is what it needs next, and `stoppedRefs` are the refs it was resolving.
 */
class DeepRefSignal extends Error {
  readonly target: RefTarget
  readonly stoppedRefs: ReadonlyArray<string>

  constructor(target: RefTarget, stoppedRefs: ReadonlyArray<string>) {
    super(`Parsing "${target.ref}" nests too deep.`)
    this.target = target
    this.stoppedRefs = stoppedRefs
  }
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
  readonly #mergedNodeCache = new Map<string, ast.SchemaNode | undefined>()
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
    return this.#resolveTarget({ ref: refPath, key: refPath, cache: this.#resolvedNodeCache, parse: () => this.#parseTarget(refPath, parse) })
  }

  #parseTarget(refPath: string, parse: ParseFn): ast.SchemaNode | undefined {
    let schema: SchemaObject | null | undefined
    try {
      schema = this.resolve<SchemaObject | null>(refPath)
    } catch (error) {
      // A missing ref outside a build is no node; any other error is a real failure.
      if (Diagnostics.isError(error) && error.diagnostic.code === Diagnostics.code.refNotFound) return undefined
      throw error
    }
    // A target that is the value `null` is no schema either.
    return schema == null ? undefined : parse({ schema })
  }

  /**
   * Parses a schema built from the target of `refPath`, such as the target with the keywords next to a
   * `$ref` merged in, once per `key`. Like `resolveNode`, it marks `refPath` as resolving while `parse`
   * runs, so a `$ref` back to it resolves as a cycle, and returns `undefined` when `refPath` already is.
   */
  resolveMergedNode(refPath: string, key: string, parse: () => ast.SchemaNode): ast.SchemaNode | undefined {
    return this.#resolveTarget({ ref: refPath, key, cache: this.#mergedNodeCache, parse })
  }

  #resolveTarget(target: RefTarget): ast.SchemaNode | undefined {
    const { ref, key, cache } = target
    if (this.#resolvingRefs.has(ref)) return undefined
    if (cache.has(key)) return cache.get(key)
    if (this.#depth === 0) return this.#parseChain(target)
    // The innermost parses are the last refs added, so they are the ones `#parseChain` starts again.
    if (this.#depth >= MAX_NESTED_REFS) throw new DeepRefSignal(target, [...this.#resolvingRefs].slice(-this.#depth))
    return this.#parseOnce(target)
  }

  /**
   * Parses `start` and every target it needs without overflowing the call stack on a long chain of refs. A parse that
   * nests too deep stops at the target it needs next. That target is parsed first, then the stopped parse starts again
   * and finds it in the cache. The refs of a stopped parse still count as resolving, so a cycle ends at the same ref as
   * in a nested parse.
   */
  #parseChain(start: RefTarget): ast.SchemaNode | undefined {
    const waiting: Array<{ target: RefTarget; stoppedRefs: ReadonlyArray<string> }> = [{ target: start, stoppedRefs: [] }]
    try {
      for (let current = waiting.at(-1); current; current = waiting.at(-1)) {
        try {
          this.#parseOnce(current.target)
        } catch (error) {
          if (!(error instanceof DeepRefSignal)) throw error
          for (const ref of error.stoppedRefs) this.#resolvingRefs.add(ref)
          waiting.push(error)
          continue
        }
        waiting.pop()
        for (const ref of current.stoppedRefs) this.#resolvingRefs.delete(ref)
      }
    } finally {
      this.#resolvingRefs.clear()
    }
    return start.cache.get(start.key)
  }

  #parseOnce({ ref, key, cache, parse }: RefTarget): ast.SchemaNode | undefined {
    this.#resolvingRefs.add(ref)
    this.#depth++
    try {
      const node = parse()
      cache.set(key, node)
      return node
    } finally {
      this.#depth--
      this.#resolvingRefs.delete(ref)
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
