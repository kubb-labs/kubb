/**
 * JSON-Pointer prefix for schemas declared under `components.schemas` in an OpenAPI document.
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
 * HTTP methods that count as operations on an OpenAPI path item. Other keys
 * (`parameters`, `summary`, `$ref`, vendor extensions) are skipped when iterating operations.
 * `query` is the OpenAPI 3.2 field for the HTTP QUERY method (RFC 10008).
 */
export const SUPPORTED_METHODS: ReadonlySet<string> = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'])
