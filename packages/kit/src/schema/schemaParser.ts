import { defaultSchemaOptions } from '@internals/utils'
import { ast } from '@kubb/ast'
import { arrayKeywords } from './constants.ts'
import { acceptAnyValue, isAnnotationMember } from './converters/composition.ts'
import { isNullable, trackSchemaCopy } from './guards.ts'
import { createKeywords, type KeywordOptions } from './keywords.ts'
import { createNode } from './node.ts'
import type { SchemaOptions } from './options.ts'
import type { Refs } from './refs.ts'
import { type ConvertContext, type ParseSchema, schemaRules } from './schemaRules.ts'
import { createSchemaScanner } from './schemaScanner.ts'
import { flattenSchema } from './schemaShape.ts'
import type { SchemaDocument, SchemaObject } from './types.ts'

/**
 * The name a schema has in the tree, by the `$ref` to it. `get` returns `undefined` when the last part of the ref is the name.
 */
export type SchemaNames = Pick<ReadonlyMap<string, string>, 'get' | 'has'>

export type SchemaParserOptions = {
  document: SchemaDocument
  refs: Refs
  names?: SchemaNames
  options?: Partial<SchemaOptions>
  /**
   * In `'preserve'` mode, a union member whose schema already pins the discriminator to its mapped values stays whole.
   *
   * @default 'preserve'
   */
  discriminatorMode?: ConvertContext['discriminatorMode']
  /**
   * Keeps keywords next to a `$ref` from changing its target, as in JSON Schema up to draft 7.
   *
   * @default false
   */
  ignoreRefSiblings?: boolean
  keywords?: KeywordOptions
}

/**
 * `unevaluated*` also sees what composition siblings evaluate, so with such a sibling it is dropped to keep the schema open.
 */
function hasUnevaluatedSiblings(schema: SchemaObject): boolean {
  if (schema.unevaluatedProperties === undefined && schema.unevaluatedItems === undefined) return false
  return [schema.allOf, schema.anyOf, schema.oneOf, schema.if, schema.dependentSchemas, schema.$ref].some((value) => value !== undefined)
}

function isKeyList(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === 'string')
}

/**
 * Turns the JSON Schemas of one spec into schema nodes: `parse` sends each schema through the ordered
 * `schemaRules` table.
 *
 * @internal
 */
export class SchemaParser {
  readonly #context: Pick<ConvertContext, 'document' | 'refs' | 'names' | 'options' | 'discriminatorMode' | 'ignoreRefSiblings' | 'keywords' | 'parse'>
  readonly #scanner = createSchemaScanner()
  // The key lists of the presence checks `#requireKeys` builds, so two entries that check the same keys compare equal.
  readonly #presenceKeys = new WeakMap<ast.SchemaNode, string>()

  constructor({ options, discriminatorMode = 'preserve', ignoreRefSiblings = false, keywords, ...rest }: SchemaParserOptions) {
    this.#context = {
      ...rest,
      discriminatorMode,
      ignoreRefSiblings,
      keywords: createKeywords(keywords),
      options: { ...defaultSchemaOptions, ...options },
      parse: this.parse,
    }
  }

  /**
   * Converts one JSON Schema into a `SchemaNode`, through the first matching rule of `schemaRules`. With a `pointer`, the
   * node and what it holds know their place in the spec, so a problem shows the line.
   */
  parse: ParseSchema = ({ schema, name, pointer }) => {
    if (pointer) {
      // A copy, since several places can share one node.
      const node = { ...this.parse({ schema, name }) }
      this.#scanner.scan(node, pointer)
      return node
    }

    // A JSON Schema boolean: `true` accepts any value and `false` accepts none.
    if (typeof schema === 'boolean') {
      return ast.factory.createSchema({ type: schema ? (this.#context.options.emptySchemaType as ast.ScalarSchemaType) : 'never', name: name ?? undefined })
    }

    const flattenedSchema = flattenSchema(schema)
    if (flattenedSchema !== schema) {
      // `flattenSchema` keeps the first value of each keyword, so the conditionals of the schema and of every member are read on their own.
      const { if: _if, then: _then, else: _else, dependentRequired: _required, dependentSchemas: _schemas, ...shape } = flattenedSchema
      trackSchemaCopy({ copy: shape, source: schema })
      return this.#withConditionals(this.parse({ schema: shape, name }), [schema, ...(schema.allOf as Array<SchemaObject>)])
    }
    if (hasUnevaluatedSiblings(schema)) {
      const { unevaluatedProperties: _properties, unevaluatedItems: _items, ...open } = schema
      trackSchemaCopy({ copy: open, source: schema })
      return this.parse({ schema: open, name })
    }

    return this.#convert({ schema, name })
  }

  /**
   * Reports `KUBB_UNSUPPORTED_FORMAT`, once per format. Call it after the last `parse`.
   */
  report(): void {
    this.#scanner.report()
  }

  #convert({ schema, name }: { schema: SchemaObject; name?: string | null }): ast.SchemaNode {
    const { keywords } = this.#context
    const nullable = isNullable(schema, keywords) || undefined
    const defaultValue = schema.default === null && nullable ? undefined : schema.default
    const type = Array.isArray(schema.type) ? (schema.type.find((t) => t !== 'null') ?? schema.type[0]) : schema.type

    const context: ConvertContext = { ...this.#context, schema, name, nullable, defaultValue, type }

    const rule = schemaRules.find((entry) => entry.match(context))
    const node = rule ? rule.convert(context) : createNode(context, { type: context.options.emptySchemaType as ast.ScalarSchemaType })

    // `allOf` members that hold only annotations and `if`/`then`/`else` are not parsed as members, so read their conditionals here.
    const annotationMembers = Array.isArray(schema.allOf) ? (schema.allOf as Array<SchemaObject>).filter((member) => isAnnotationMember(member, keywords)) : []
    return this.#withConditionals(node, [schema, ...annotationMembers])
  }

  #requireKeys(keys: Array<string>): ast.SchemaNode {
    const unknown = ast.factory.createSchema({ type: ast.schema.types.unknown })
    const node = ast.factory.createSchema({
      type: ast.schema.types.object,
      primitive: 'object',
      properties: keys.map((name) => ast.factory.createProperty({ name, required: true, schema: unknown })),
    })
    this.#presenceKeys.set(node, keys.join('\0'))
    return node
  }

  #withConditionals(node: ast.SchemaNode, sources: Array<SchemaObject>): ast.SchemaNode {
    const conditionals = sources.flatMap((source) => this.#toConditionals(source))
    // A collapsed one-member `allOf` already carries the conditionals of its member, so a repeated entry is skipped.
    const existing = new Set((node.conditionals ?? []).map((entry) => this.#presenceKey(entry)))
    const added = conditionals.filter((entry) => {
      const key = this.#presenceKey(entry)
      return key === undefined || !existing.has(key)
    })
    return added.length ? { ...node, conditionals: [...(node.conditionals ?? []), ...added] } : node
  }

  // The keys an entry checks for presence, or `undefined` when a branch checks more than presence and the entry is always kept.
  #presenceKey({ if: condition, then: thenNode, else: elseNode }: NonNullable<ast.SchemaNode['conditionals']>[number]): string | undefined {
    const keys = [condition, thenNode, elseNode].map((branch) => (branch ? this.#presenceKeys.get(branch) : ''))
    return keys.includes(undefined) ? undefined : keys.join('\n')
  }

  #toBranch(value: unknown): ast.SchemaNode | undefined {
    // A boolean schema is a branch too: `then: false` fails every value that reaches it.
    if (typeof value === 'boolean') return acceptAnyValue(this.parse({ schema: value }))
    if (!value || typeof value !== 'object') return undefined
    const { required, type, ...rest } = value as SchemaObject
    // A subschema with only `required`, such as `{ required: ['postalCode'] }`, would otherwise parse as `unknown`.
    if (Array.isArray(required) && required.length && (type === undefined || type === 'object') && !Object.keys(rest).length) return this.#requireKeys(required)
    // As a type, array keywords without `type` infer nothing. A branch checks the value, so they count there.
    const isArrayCheck = type === undefined && arrayKeywords.some((key) => rest[key] !== undefined)
    return acceptAnyValue(this.parse({ schema: (isArrayCheck ? { ...value, type: 'array' } : value) as SchemaObject }))
  }

  #toConditionals(schema: SchemaObject): NonNullable<ast.SchemaNode['conditionals']> {
    const entries = (value: unknown) => (value && typeof value === 'object' ? Object.entries(value) : [])
    const conditionals: NonNullable<ast.SchemaNode['conditionals']> = []

    const condition = this.#toBranch(schema.if)
    if (condition) {
      const thenNode = this.#toBranch(schema.then)
      const elseNode = this.#toBranch(schema.else)
      conditionals.push({ if: condition, ...(thenNode && { then: thenNode }), ...(elseNode && { else: elseNode }) })
    }
    for (const [key, required] of entries(schema.dependentRequired)) {
      if (isKeyList(required)) conditionals.push({ if: this.#requireKeys([key]), then: this.#requireKeys(required) })
    }
    for (const [key, dependent] of entries(schema.dependentSchemas)) {
      const thenNode = this.#toBranch(dependent)
      if (thenNode) conditionals.push({ if: this.#requireKeys([key]), then: thenNode })
    }

    return conditionals
  }
}

export function createSchemaParser(ctx: SchemaParserOptions): SchemaParser {
  return new SchemaParser(ctx)
}
