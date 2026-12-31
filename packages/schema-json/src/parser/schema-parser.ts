import { ast } from '@kubb/kit'
import { DEFAULT_PARSER_OPTIONS } from '../schema/parser-options.ts'
import { isAnnotationMember } from '../converters/all-of.ts'
import { addConditionals } from '../converters/conditionals.ts'
import { createNode } from '../schema/create-node.ts'
import type { ConvertContext, ParseFn } from '../schema/convert-context.ts'
import { schemaRules } from './schema-rules.ts'
import { flattenSchema } from '../schema/schema-shape.ts'
import { getDefault, isNullable, trackSchemaCopy } from '../schema/schema-checks.ts'
import type { Refs } from '../schema/refs.ts'
import type { DiscriminatorMode, SchemaObject } from '../schema/schema-object.ts'
import type { ParserOptions } from '../schema/parser-options.ts'
import { readMembers } from '../schema/subschemas.ts'

/**
 * What the converter needs to know about the spec it reads schemas from.
 */
export type SchemaParserOptions = {
  refs: Refs
  /**
   * The named schemas of the spec. Leave it out for a fragment, whose `$ref`s can point outside it.
   */
  definitions?: Record<string, unknown> | undefined
  /**
   * Whether the spec ignores keywords next to a `$ref`, as Swagger 2.0 and OpenAPI 3.0 do.
   *
   * @default false
   */
  isLegacy?: boolean | undefined
  /**
   * Renames from `getSchemas`, keyed by the collision-renamed component or nested `$defs` pointer.
   * `convertRef` stamps `targetName` from it at ref creation, so refs to renamed schemas resolve
   * to the emitted name without a post-parse pass.
   */
  renames?: ReadonlyMap<string, string> | undefined
  options?: { [K in keyof ParserOptions]?: ParserOptions[K] | undefined } | undefined
  /**
   * How a `discriminator` is read. In `'preserve'` mode, a union member whose schema already
   * pins the discriminator to its mapped values stays whole.
   *
   * @default 'preserve'
   */
  discriminatorMode?: DiscriminatorMode | undefined
}

/**
 * `unevaluated*` also sees what composition siblings evaluate, so with such a sibling it is dropped to keep the schema open.
 */
// Read key by key, so an option passed as `undefined` keeps its default.
function mergeOptions(options: SchemaParserOptions['options'] = {}): ParserOptions {
  return {
    dateType: options.dateType ?? DEFAULT_PARSER_OPTIONS.dateType,
    integerType: options.integerType ?? DEFAULT_PARSER_OPTIONS.integerType,
    unknownType: options.unknownType ?? DEFAULT_PARSER_OPTIONS.unknownType,
    emptySchemaType: options.emptySchemaType ?? DEFAULT_PARSER_OPTIONS.emptySchemaType,
    enumSuffix: options.enumSuffix ?? DEFAULT_PARSER_OPTIONS.enumSuffix,
  }
}

function hasUnevaluatedSiblings(schema: SchemaObject): boolean {
  if (schema.unevaluatedProperties === undefined && schema.unevaluatedItems === undefined) return false
  return [schema.allOf, schema.anyOf, schema.oneOf, schema.if, schema.dependentSchemas, schema.$ref].some((value) => value !== undefined)
}

/**
 * The schema converter bound to one spec: `parse` dispatches each schema through the
 * ordered `schemaRules` table, with the parser options merged once.
 *
 * @internal
 */
export class SchemaParser {
  readonly #definitions: Record<string, unknown> | undefined
  readonly #isLegacy: boolean
  readonly #refs: Refs
  readonly #renames: ReadonlyMap<string, string> | undefined
  readonly #options: ParserOptions
  readonly #discriminatorMode: DiscriminatorMode

  constructor(ctx: SchemaParserOptions) {
    this.#definitions = ctx.definitions
    this.#isLegacy = ctx.isLegacy ?? false
    this.#refs = ctx.refs
    this.#renames = ctx.renames
    this.#options = mergeOptions(ctx.options)
    this.#discriminatorMode = ctx.discriminatorMode ?? 'preserve'
  }

  /**
   * Converts one schema into a `SchemaNode`, through the first matching rule of `schemaRules`.
   */
  parse: ParseFn = ({ schema, name }) => {
    const options = this.#options
    // A JSON Schema boolean: `true` accepts any value and `false` accepts none.
    if (typeof schema === 'boolean') {
      return ast.factory.createSchema({ type: schema ? (options.emptySchemaType as ast.ScalarSchemaType) : 'never', name })
    }

    const flattenedSchema = flattenSchema(schema)
    if (flattenedSchema !== schema) {
      // `flattenSchema` keeps the first value of each keyword, so the conditionals of the schema and of every member are read on their own.
      const { if: _if, then: _then, else: _else, dependentRequired: _required, dependentSchemas: _schemas, ...shape } = flattenedSchema
      trackSchemaCopy({ copy: shape, source: schema })
      return addConditionals({ node: this.parse({ schema: shape, name }), sources: [schema, ...readMembers(schema, 'allOf')], parse: this.parse })
    }
    if (hasUnevaluatedSiblings(schema)) {
      const { unevaluatedProperties: _properties, unevaluatedItems: _items, ...open } = schema
      trackSchemaCopy({ copy: open, source: schema })
      return this.parse({ schema: open, name })
    }

    return this.#convert({ schema, name })
  }

  #convert({ schema, name }: { schema: SchemaObject; name?: string | undefined }): ast.SchemaNode {
    const options = this.#options
    const nullable = isNullable(schema) || undefined
    const defaultValue = getDefault({ schema, nullable })
    const type = Array.isArray(schema.type) ? (schema.type.find((t) => t !== 'null') ?? schema.type[0]) : schema.type

    const context: ConvertContext = {
      schema,
      name,
      nullable,
      defaultValue,
      type,
      options,
      discriminatorMode: this.#discriminatorMode,
      parse: this.parse,
      definitions: this.#definitions,
      isLegacy: this.#isLegacy,
      refs: this.#refs,
      renames: this.#renames,
    }

    const rule = schemaRules.find((entry) => entry.match(context))
    const node = rule ? rule.convert(context) : createNode(context, { type: options.emptySchemaType as ast.ScalarSchemaType })

    // `allOf` members that hold only annotations and `if`/`then`/`else` are not parsed as members, so read their conditionals here.
    const annotationMembers = readMembers(schema, 'allOf').filter(isAnnotationMember)
    return addConditionals({ node, sources: [schema, ...annotationMembers], parse: this.parse })
  }
}

/**
 * Creates the schema converter bound to one spec.
 *
 * @internal
 */
export function createSchemaParser(ctx: SchemaParserOptions): SchemaParser {
  return new SchemaParser(ctx)
}
