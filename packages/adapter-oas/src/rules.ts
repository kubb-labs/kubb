import { getExternalDocs, memo, SCHEMA_REF_PREFIX } from '@internals/utils'
import { createDiscriminatorRule, type Discriminator, plainRefRule, type SchemaRule } from '@kubb/kit'
import type { DiscriminatorObject, SchemaObject } from './types.ts'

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
const nullableRule: SchemaRule = {
  match: ({ schema }) => 'nullable' in schema || 'x-nullable' in schema,
  convert({ schema, next }) {
    const node = next()
    const { nullable, 'x-nullable': legacyNullable } = schema as SchemaObject
    // Kubb reads a `null` type itself.
    if ((nullable ?? legacyNullable ?? null) !== true || node.type === 'null') return node

    return node.default === null ? { ...node, nullable: true, default: undefined } : { ...node, nullable: true }
  },
}

// `example` comes from OpenAPI 3.0. The `examples` of JSON Schema win.
const exampleRule: SchemaRule = {
  match: ({ schema }) => (schema as SchemaObject).example !== undefined && !Array.isArray(schema.examples),
  convert: ({ schema, next }) => next({ ...schema, examples: [(schema as SchemaObject).example] } as typeof schema),
}

const externalDocsRule: SchemaRule = {
  match: ({ schema }) => 'externalDocs' in schema,
  convert({ schema, next }) {
    const node = next()
    const externalDocs = getExternalDocs((schema as SchemaObject).externalDocs)

    return externalDocs && node.type !== 'null' ? { ...node, externalDocs } : node
  },
}

/**
 * Lists the rules for what OpenAPI adds to JSON Schema. A spec upgraded from Swagger 2.0 or OpenAPI 3.0 keeps a `$ref`
 * with other keywords a reference, as those versions read it.
 */
export function createRules({ isLegacy, discriminator }: { isLegacy: boolean; discriminator: 'preserve' | 'propagate' }): ReadonlyArray<SchemaRule> {
  const discriminatorRule = createDiscriminatorRule({ keyword: 'discriminator', read: readDiscriminator, mode: discriminator, narrowBase: !isLegacy })

  return [nullableRule, exampleRule, externalDocsRule, ...(isLegacy ? [plainRefRule] : []), discriminatorRule]
}
