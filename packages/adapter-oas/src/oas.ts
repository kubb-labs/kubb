import { metaDataKeys } from '@internals/utils'
import type { Document, ReferenceObject, SchemaObject } from './types.ts'

const legacyDocuments = new WeakSet<Document>()

/**
 * Marks a document upgraded from Swagger 2.0 or OpenAPI 3.0, which ignores keywords next to a `$ref`.
 */
export function markLegacyDocument(document: Document): void {
  legacyDocuments.add(document)
}

/**
 * Returns `true` for a document upgraded from Swagger 2.0 or OpenAPI 3.0.
 */
export function isLegacyDocument(document: Document | undefined): boolean {
  return !!document && legacyDocuments.has(document)
}

/**
 * Returns `true` for an OpenAPI 3.2 or later document. Swagger 2.0 and OpenAPI 3.0 documents are
 * upgraded to 3.1 before parsing, so `openapi` is always set here.
 */
export function isOpenApi32(document: Document): boolean {
  const [major = 0, minor = 0] = String(document.openapi).split('.').map(Number)
  return major > 3 || (major === 3 && minor >= 2)
}

/**
 * Keywords that only annotate a schema. A schema with nothing else does not constrain the value.
 */
const annotationKeywords = new Set([...metaDataKeys, 'example', 'externalDocs'])

/**
 * Returns the binary schema for a non-JSON entry the OAS 3.1 upgrade emptied out, or `undefined`
 * when the entry carries a schema of its own. The upgrade rewrites `format: 'binary'` into
 * `contentMediaType` and drops it whenever it only repeats the media type key, for any binary
 * media type (`application/octet-stream`, `application/pdf`, `image/png`, ...), not just
 * `application/octet-stream`. Without the fallback such a body resolves to the empty schema type
 * instead of a blob. Annotations such as `description` survive the upgrade and are kept.
 */
export function getBinaryFallbackSchema(mediaType: string | undefined, schema: SchemaObject | ReferenceObject | boolean | undefined): SchemaObject | undefined {
  if (!mediaType || isJsonMimeType(mediaType)) return undefined
  if (schema && Object.keys(schema).some((key) => !annotationKeywords.has(key) && !key.startsWith('x-'))) return undefined

  return { ...(schema as SchemaObject | undefined), type: 'string', contentMediaType: 'application/octet-stream' }
}

/**
 * MIME type fragments that mark a media type as JSON-like.
 *
 * A content type is JSON when it contains any of these substrings. The `+json` entry catches
 * structured-syntax suffixes such as `application/vnd.api+json`.
 */
const jsonMimeFragments = ['application/json', 'application/x-json', 'text/json', 'text/x-json', '+json'] as const

/**
 * Returns `true` when a media type string is JSON-like.
 *
 * @example
 * ```ts
 * isJsonMimeType('application/json')         // true
 * isJsonMimeType('application/vnd.api+json') // true
 * isJsonMimeType('multipart/form-data')      // false
 * ```
 */
export function isJsonMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase()
  return jsonMimeFragments.some((fragment) => lower.includes(fragment))
}
