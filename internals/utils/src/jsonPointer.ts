/**
 * Escapes a single JSON pointer reference token per RFC 6901 (`~` → `~0`, `/` → `~1`), so a
 * name holding those characters maps to a distinct pointer.
 *
 * @example
 * ```ts
 * escapePointerToken('/pets/{id}') // '~1pets~1{id}'
 * ```
 */
export function escapePointerToken(token: string): string {
  return token.replaceAll('~', '~0').replaceAll('/', '~1')
}

/**
 * Unescapes one JSON pointer token per RFC 6901 (`~1` → `/`, then `~0` → `~`).
 */
export function unescapePointerToken(token: string): string {
  return token.replaceAll('~1', '/').replaceAll('~0', '~')
}

/**
 * Reads the value a local `#/...` pointer names in `root`. Returns `undefined` for a pointer that names nothing, or that
 * holds a malformed `%` escape. A key that matches as written wins over its percent-decoded form, and an extra `/` is ignored.
 */
export function readPointer(root: unknown, pointer: string): unknown {
  try {
    return pointer
      .replace(/^#\/?/, '')
      .split('/')
      .reduce((value: unknown, token) => {
        if (value == null) return undefined
        const literal = unescapePointerToken(token)
        if (!token && !Object.hasOwn(value, token)) return value
        // Decode after the split, so an encoded `%2F` stays inside its token, then unescape `~1` and `~0` (RFC 6901).
        const key = Object.hasOwn(value, literal) ? literal : unescapePointerToken(decodeURIComponent(token))

        return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined
      }, root)
  } catch {
    return undefined
  }
}

/**
 * Keys whose value maps names the user chose to entries: `properties`-like schema maps, schema definitions,
 * and the OpenAPI component and path-level maps. An entry name here is never a keyword, so `x-rate-limit`
 * under `headers` is a real header, not a vendor extension, and a property named `default` holds a schema.
 */
export const namedEntryKeys: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
  'schemas',
  'headers',
  'responses',
  'parameters',
  'requestBodies',
  'examples',
  'links',
  'callbacks',
  'securitySchemes',
  'securityDefinitions',
  'pathItems',
])
