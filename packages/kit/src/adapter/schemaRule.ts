import type { ast } from '@kubb/ast'

/**
 * Converts one schema of the spec, from the first rule on.
 */
export type ParseSchema = (entry: { schema: unknown; name?: string | null; pointer?: string }) => ast.SchemaNode

/**
 * The named schemas of a spec: the ones that get a declaration of their own.
 */
export type SchemaNames = {
  /**
   * The name of the schema a `$ref` points to. `undefined` when the last part of the ref is the name.
   */
  get(ref: string): string | undefined
  /**
   * Whether a `$ref` points to a named schema. Any other target is read in the place of the `$ref`.
   */
  has(ref: string): boolean
  /**
   * The `$ref` of the schema with this name.
   */
  getRef(name: string): string | undefined
}

/**
 * What a rule gets for one schema.
 */
export type SchemaRuleContext<TSchema = unknown> = {
  schema: TSchema
  /**
   * The name of the schema, or the start of the name of an enum in it.
   */
  name: string | null | undefined
  /**
   * Where the schema is in the spec, when the adapter passed it.
   */
  pointer: string | undefined
  /**
   * Converts a nested schema, from the first rule on.
   */
  parse: ParseSchema
  /**
   * Converts this schema with the rules after this one. Pass a changed copy of the schema to convert that copy.
   */
  next(schema?: TSchema): ast.SchemaNode
  names: SchemaNames
}

/**
 * Converts the schemas it matches into a `SchemaNode`. Kubb has no rules of its own: an adapter lists the rules for its spec.
 *
 * @experimental It can change in a minor release.
 */
export type SchemaRule<TSchema = unknown> = {
  /**
   * Returns `true` when this rule reads the schema.
   */
  match(context: SchemaRuleContext<TSchema>): boolean
  /**
   * Returns the node for the schema.
   */
  convert(context: SchemaRuleContext<TSchema>): ast.SchemaNode
  /**
   * Runs after the last schema, to report what the rule collected.
   */
  finish?(): void
}

/**
 * Defines a rule for the `rules` of an adapter. It returns the rule as it is, with `schema`, `next` and `parse` typed.
 *
 * @example A keyword that allows `null`
 * ```ts
 * const nullableRule = defineSchemaRule<{ nullable?: boolean }>({
 *   match: ({ schema }) => 'nullable' in schema,
 *   convert({ schema, next }) {
 *     const node = next()
 *
 *     return schema.nullable === true ? { ...node, nullable: true } : node
 *   },
 * })
 * ```
 *
 * @experimental It can change in a minor release.
 */
export function defineSchemaRule<TSchema = Record<string, unknown>>(rule: SchemaRule<TSchema>): SchemaRule<TSchema> {
  return rule
}
