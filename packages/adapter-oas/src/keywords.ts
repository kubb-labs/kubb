import { memo, SCHEMA_REF_PREFIX } from '@internals/utils'
import type { Discriminator, KeywordOptions } from '@kubb/kit'
import type { DiscriminatorObject } from './types.ts'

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

/**
 * The keywords OpenAPI adds to JSON Schema. `x-nullable` comes from Swagger 2.0, and `example` from OpenAPI 3.0.
 */
export const openApiKeywords: KeywordOptions = {
  nullable: ['nullable', 'x-nullable'],
  examples: ['example'],
  annotations: ['xml'],
  discriminator: readDiscriminator,
}
