/**
 * How a spec's schemas map to AST nodes when the user sets no option.
 */
export const defaultSchemaOptions = {
  dateType: 'string',
  integerType: 'bigint',
  unknownType: 'unknown',
  emptySchemaType: 'unknown',
  enumSuffix: 'enum',
} as const

/**
 * JSON-Pointer prefix for schemas declared under `components.schemas` in a spec.
 *
 * Used when building or parsing `$ref` strings.
 *
 * @example
 * ```ts
 * `${SCHEMA_REF_PREFIX}Pet` // '#/components/schemas/Pet'
 * ```
 */
export const SCHEMA_REF_PREFIX = '#/components/schemas/' as const

/**
 * The 2020-12 meta-data vocabulary plus the OpenAPI `example`: keywords that describe a schema and constrain nothing.
 */
export const metaDataKeys: ReadonlySet<string> = new Set(['title', 'description', 'default', 'deprecated', 'readOnly', 'writeOnly', 'examples', 'example'])

export function pickStrings<TKey extends string>(source: unknown, keys: ReadonlyArray<TKey>): Partial<Record<TKey, string>> | undefined {
  if (!source || typeof source !== 'object') return undefined
  const entries = keys.flatMap((key) => {
    const value = (source as Record<string, unknown>)[key]
    return typeof value === 'string' ? [[key, value] as const] : []
  })
  return entries.length ? (Object.fromEntries(entries) as Partial<Record<TKey, string>>) : undefined
}

export function getExternalDocs(source: unknown): { url: string; description?: string } | undefined {
  const docs = pickStrings(source, ['url', 'description'])
  return docs?.url ? { url: docs.url, ...(docs.description !== undefined && { description: docs.description }) } : undefined
}

/**
 * Returns the `x-*` keys of `source` as-is, or `undefined` when there are none.
 */
export function pickExtensions(source: object | null | undefined): Record<string, unknown> | undefined {
  if (!source) return undefined
  // Runs on every schema, and most have no `x-` key, so it reads the keys alone instead of a key-value pair per key.
  const keys = Object.keys(source).filter((key) => key.startsWith('x-'))
  if (!keys.length) return undefined

  return Object.fromEntries(keys.map((key) => [key, (source as Record<string, unknown>)[key]]))
}

/**
 * Returns `true` when `obj` is a `$ref` object.
 */
export function isReference(obj?: unknown): obj is { $ref: string } {
  return !!obj && typeof obj === 'object' && '$ref' in obj
}
