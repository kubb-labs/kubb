import { getExternalDocs, memo, SCHEMA_REF_PREFIX } from '@internals/utils'
import { defineSchemaRule, type SchemaRule } from '@kubb/kit'
import type { Discriminator } from './emit/discriminator/preserve.ts'
import { trackSchemaCopy } from './emit/guards.ts'
import { createRefs, type Refs } from './refs.ts'
import { createSchemaParser, type SchemaParserOptions } from './schemaParser.ts'
import type { AdapterOasResolvedOptions, DiscriminatorObject, SchemaObject } from './types.ts'

const discriminators = new WeakMap<object, Discriminator>()

// OpenAPI allows a bare schema name, such as `Dog`, as a mapping value.
function toMappingRef(value: string): string {
  return value.includes('/') ? value : `${SCHEMA_REF_PREFIX}${value}`
}

/**
 * Reads a `discriminator` object. In Swagger 2.0 it is a string, which Kubb ignores.
 */
export function readDiscriminator(value: unknown): Discriminator | undefined {
  if (!value || typeof value !== 'object') return undefined

  return memo(discriminators, value, () => {
    const { propertyName, mapping, defaultMapping } = value as Partial<DiscriminatorObject>

    return {
      propertyName: typeof propertyName === 'string' ? propertyName : undefined,
      mapping: mapping && Object.fromEntries(Object.entries(mapping).map(([key, target]) => [key, toMappingRef(target)])),
      defaultRef: defaultMapping ? toMappingRef(defaultMapping) : undefined,
    }
  })
}

// `x-nullable` comes from Swagger 2.0. The first of the two that is set counts.
const nullableRule = defineSchemaRule<SchemaObject>({
  match: ({ schema }) => 'nullable' in schema || 'x-nullable' in schema,
  convert({ schema, next }) {
    const node = next()
    const { nullable, 'x-nullable': legacyNullable } = schema
    // Kubb reads a `null` type itself.
    if ((nullable ?? legacyNullable ?? null) !== true || node.type === 'null') return node

    return node.default === null ? { ...node, nullable: true, default: undefined } : { ...node, nullable: true }
  },
})

// `example` comes from OpenAPI 3.0. The `examples` of JSON Schema win.
const exampleRule = defineSchemaRule<{ example?: unknown; examples?: unknown }>({
  match: ({ schema }) => schema.example !== undefined && !Array.isArray(schema.examples),
  convert({ schema, next }) {
    const copy = { ...schema, examples: [schema.example] }
    trackSchemaCopy({ copy, source: schema })

    return next(copy)
  },
})

const externalDocsRule = defineSchemaRule<SchemaObject>({
  match: ({ schema }) => 'externalDocs' in schema,
  convert({ schema, next }) {
    const node = next()
    const externalDocs = getExternalDocs(schema.externalDocs)

    return externalDocs && node.type !== 'null' ? { ...node, externalDocs } : node
  },
})

type RuleOptions = {
  refs: Refs
  options: AdapterOasResolvedOptions
  isLegacy: boolean
}

/**
 * Creates the rule that reads an OpenAPI schema: the JSON Schema rules, with the rules for what OpenAPI adds to them. A spec
 * upgraded from Swagger 2.0 or OpenAPI 3.0 keeps a `$ref` with other keywords a reference, as those versions read it.
 */
export function createRule({ refs, options, isLegacy }: RuleOptions): SchemaRule {
  return createSchemaParser({
    refs,
    options,
    rules: [nullableRule, exampleRule, externalDocsRule],
    discriminator: { keyword: 'discriminator', read: readDiscriminator, mode: options.discriminator, narrowBase: !isLegacy },
    plainRefs: isLegacy,
  }).rule
}

type JsonSchemaRuleOptions = Omit<SchemaParserOptions, 'refs'> & {
  /**
   * The spec the `$ref`s point into.
   */
  document: object
}

/**
 * Creates the rule that reads JSON Schema, for `rules` of an adapter whose spec holds JSON Schemas, such as AsyncAPI. Pass
 * the rules for the keywords the spec adds as `rules`, and how it writes a discriminator as `discriminator`.
 *
 * @example
 * ```ts
 * rules: ({ document, options }) => [createJsonSchemaRule({ document: document.value, options })],
 * ```
 *
 * @experimental It can change in a minor release.
 */
export function createJsonSchemaRule({ document, ...options }: JsonSchemaRuleOptions): SchemaRule {
  return createSchemaParser({ ...options, refs: createRefs(document) }).rule
}
