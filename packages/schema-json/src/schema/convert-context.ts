import type { ast } from '@kubb/kit'
import type { ParserOptions } from './parser-options.ts'
import type { Refs } from './refs.ts'
import type { DiscriminatorMode, SchemaObject } from './schema-object.ts'

/**
 * Recurses into a nested schema. Converters call this instead of capturing the parser closure,
 * so each converter stays a standalone function.
 */
export type ParseFn = (entry: { schema: SchemaObject | boolean; name?: string | null | undefined }) => ast.SchemaNode

/**
 * Everything a converter receives: the per-schema derivations plus the parser instance's
 * recursion seam, named schemas, `$ref` service and collision renames.
 */
export type ConvertContext = {
  schema: SchemaObject
  name: string | null | undefined
  nullable: true | undefined
  defaultValue: unknown
  /** First non-`null` entry of an OAS 3.1 multi-type array, or the plain `type`. */
  type: string | undefined
  options: ParserOptions
  discriminatorMode: DiscriminatorMode
  parse: ParseFn
  /** The named schemas a `$ref` can point at. Without them, a `$ref` that does not resolve stays a reference. */
  definitions: Record<string, unknown> | undefined
  /** Whether the spec ignores keywords next to a `$ref`, as Swagger 2.0 and OpenAPI 3.0 do. */
  isLegacy: boolean
  refs: Refs
  renames?: ReadonlyMap<string, string> | undefined
}

/**
 * One entry in the ordered schema rule table: a predicate paired with a converter. `match`
 * fully decides whether this rule owns the context, so `convert` always produces a node.
 */
export type SchemaRule = {
  /**
   * Returns `true` when this rule is responsible for the given context.
   */
  match: (context: ConvertContext) => boolean
  /**
   * Produces a node for the context.
   */
  convert: (context: ConvertContext) => ast.SchemaNode
}
