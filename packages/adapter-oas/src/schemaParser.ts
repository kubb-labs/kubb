import { defaultSchemaOptions } from '@internals/utils'
import { ast, type ParseSchema, type SchemaRule, type SchemaRuleContext } from '@kubb/kit'
import { arrayKeywords } from './constants.ts'
import { acceptAnyValue } from './emit/converters/composition.ts'
import { hoistAnnotations, isAnnotationMember, isNullable, trackSchemaCopy } from './emit/guards.ts'
import { createNode } from './emit/node.ts'
import type { SchemaOptions } from './parserOptions.ts'
import type { Refs } from './refs.ts'
import { createDiscriminatorRule } from './emit/discriminator/discriminatorRule.ts'
import type { DiscriminatorRuleOptions } from './emit/discriminator/preserve.ts'
import { type ConvertContext, type ConvertRule, plainRefRule, schemaRules } from './emit/parseSchema.ts'
import { createSchemaScanner } from './schemaDiagnostics.ts'
import { flattenSchema } from './emit/schemaShape.ts'
import type { SchemaObject } from './types.ts'

export type SchemaParserOptions = {
  refs: Refs
  options?: Partial<SchemaOptions>
  /**
   * The rules for the keywords a spec adds to JSON Schema. They run before the JSON Schema rules, on a schema that
   * is an object.
   */
  rules?: ReadonlyArray<ConvertRule>
  /**
   * How the spec writes a discriminator. Without it, no keyword tells the members of a union apart.
   */
  discriminator?: DiscriminatorRuleOptions
  /**
   * Keeps a `$ref` with other keywords a reference, as JSON Schema reads it up to draft 7.
   */
  plainRefs?: boolean
}

// An option that is `undefined` must not replace the default.
function pickDefined(options: object): Partial<SchemaOptions> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined))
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
 * Reads the JSON Schemas of one spec. Its `rule` goes to `rules` of an adapter: it readies a schema, then converts it with
 * the rules of the adapter and the ordered `schemaRules` table.
 *
 * @internal
 */
export class SchemaParser {
  readonly rule: SchemaRule
  readonly #refs: Refs
  readonly #options: SchemaOptions
  readonly #table: ReadonlyArray<ConvertRule>
  readonly #scanner = createSchemaScanner()
  // The key lists of the presence checks `#requireKeys` builds, so two entries that check the same keys compare equal.
  readonly #presenceKeys = new WeakMap<ast.SchemaNode, string>()

  constructor({ refs, options = {}, rules = [], discriminator, plainRefs = false }: SchemaParserOptions) {
    this.#refs = refs
    this.#options = { ...defaultSchemaOptions, ...pickDefined(options) }
    this.#table = [...rules, ...(plainRefs ? [plainRefRule] : []), ...(discriminator ? [createDiscriminatorRule(discriminator)] : []), ...schemaRules]
    this.rule = { match: () => true, convert: (context) => this.#prepare(context), finish: () => this.#scanner.report() }
  }

  /**
   * Readies one schema for the rule table. With a `pointer`, the node and what it holds know their place in the spec,
   * so a problem shows the line.
   */
  #prepare(source: SchemaRuleContext): ast.SchemaNode {
    const { schema: declared, name, pointer, parse } = source
    if (pointer) {
      // A copy, since several places can share one node.
      const node = { ...parse({ schema: declared, name }) }
      this.#scanner.scan(node, pointer)
      return node
    }

    // An empty value, such as `payload:` in YAML, accepts everything.
    const schema = (declared ?? {}) as SchemaObject | boolean
    // A JSON Schema boolean: `true` accepts any value and `false` accepts none.
    if (typeof schema === 'boolean') {
      return ast.factory.createSchema({ type: schema ? (this.#options.emptySchemaType as ast.ScalarSchemaType) : 'never', name: name ?? undefined })
    }

    const flattenedSchema = flattenSchema(schema)
    if (flattenedSchema !== schema) {
      // `flattenSchema` keeps the first value of each keyword, so the conditionals of the schema and of every member are read on their own.
      const { if: _if, then: _then, else: _else, dependentRequired: _required, dependentSchemas: _schemas, ...shape } = flattenedSchema
      trackSchemaCopy({ copy: shape, source: schema })
      return this.#withConditionals({ node: parse({ schema: shape, name }), sources: [schema, ...(schema.allOf as Array<SchemaObject>)], parse })
    }
    if (hasUnevaluatedSiblings(schema)) {
      const { unevaluatedProperties: _properties, unevaluatedItems: _items, ...open } = schema
      trackSchemaCopy({ copy: open, source: schema })
      return parse({ schema: open, name })
    }

    const hoisted = hoistAnnotations(schema)
    // `allOf` members that hold only annotations and `if`/`then`/`else` are not parsed as members, so read their conditionals here.
    const annotationMembers = Array.isArray(hoisted.allOf) ? hoisted.allOf.filter(isAnnotationMember) : []

    return this.#withConditionals({
      node: this.#next(hoisted, source, 0),
      sources: [hoisted, ...annotationMembers],
      parse,
    })
  }

  // Converts `schema` with the first rule of the table from `index` on that matches. `next` of that rule goes on with the rules after it.
  // This runs once per schema of the spec, so it takes `source` as it is instead of one more object.
  #next(schema: SchemaObject, source: SchemaRuleContext, index: number): ast.SchemaNode {
    const rules = this.#table
    const { name, parse, names } = source
    const nullable = isNullable(schema) || undefined
    const defaultValue = schema.default === null && nullable ? undefined : schema.default
    const type = Array.isArray(schema.type) ? (schema.type.find((t) => t !== 'null') ?? schema.type[0]) : schema.type
    let at = index
    const next: ConvertContext['next'] = (changed = schema) => {
      if (changed !== schema) trackSchemaCopy({ copy: changed, source: schema })

      return this.#next(changed, source, at + 1)
    }
    const context: ConvertContext = {
      refs: this.#refs,
      options: this.#options,
      pointer: undefined,
      names,
      parse,
      schema,
      name,
      nullable,
      defaultValue,
      type,
      next,
    }

    for (; at < rules.length; at++) {
      const rule = rules[at]!
      if (rule.match(context)) return rule.convert(context)
    }

    return createNode(context, { type: context.options.emptySchemaType as ast.ScalarSchemaType })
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

  #withConditionals({ node, sources, parse }: { node: ast.SchemaNode; sources: Array<SchemaObject>; parse: ParseSchema }): ast.SchemaNode {
    const conditionals = sources.flatMap((source) => this.#toConditionals(source, parse))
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

  #toBranch(value: unknown, parse: ParseSchema): ast.SchemaNode | undefined {
    // A boolean schema is a branch too: `then: false` fails every value that reaches it.
    if (typeof value === 'boolean') return acceptAnyValue(parse({ schema: value }))
    if (!value || typeof value !== 'object') return undefined
    const { required, type, ...rest } = value as SchemaObject
    // A subschema with only `required`, such as `{ required: ['postalCode'] }`, would otherwise parse as `unknown`.
    if (Array.isArray(required) && required.length && (type === undefined || type === 'object') && !Object.keys(rest).length) return this.#requireKeys(required)
    // As a type, array keywords without `type` infer nothing. A branch checks the value, so they count there.
    const isArrayCheck = type === undefined && arrayKeywords.some((key) => rest[key] !== undefined)
    return acceptAnyValue(parse({ schema: (isArrayCheck ? { ...value, type: 'array' } : value) as SchemaObject }))
  }

  #toConditionals(schema: SchemaObject, parse: ParseSchema): NonNullable<ast.SchemaNode['conditionals']> {
    const entries = (value: unknown) => (value && typeof value === 'object' ? Object.entries(value) : [])
    const conditionals: NonNullable<ast.SchemaNode['conditionals']> = []

    const condition = this.#toBranch(schema.if, parse)
    if (condition) {
      const thenNode = this.#toBranch(schema.then, parse)
      const elseNode = this.#toBranch(schema.else, parse)
      conditionals.push({ if: condition, ...(thenNode && { then: thenNode }), ...(elseNode && { else: elseNode }) })
    }
    for (const [key, required] of entries(schema.dependentRequired)) {
      if (isKeyList(required)) conditionals.push({ if: this.#requireKeys([key]), then: this.#requireKeys(required) })
    }
    for (const [key, dependent] of entries(schema.dependentSchemas)) {
      const thenNode = this.#toBranch(dependent, parse)
      if (thenNode) conditionals.push({ if: this.#requireKeys([key]), then: thenNode })
    }

    return conditionals
  }
}

export function createSchemaParser(ctx: SchemaParserOptions): SchemaParser {
  return new SchemaParser(ctx)
}
