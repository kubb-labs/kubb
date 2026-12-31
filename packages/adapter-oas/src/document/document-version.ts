import type { Document } from './document.ts'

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
export function isLegacyDocument(document: Document): boolean {
  return legacyDocuments.has(document)
}

/**
 * Returns `true` for an OpenAPI 3.2 or later document. Swagger 2.0 and OpenAPI 3.0 documents are
 * upgraded to 3.1 before parsing, so `openapi` is always set here.
 */
export function isOpenApi32(document: Document): boolean {
  const version: unknown = document.openapi
  const [major = 0, minor = 0] = String(version).split('.').map(Number)
  return major > 3 || (major === 3 && minor >= 2)
}
