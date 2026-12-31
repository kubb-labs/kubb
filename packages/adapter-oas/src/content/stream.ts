import { ast } from '@kubb/kit'
import type { ReferenceObject, Refs, SchemaObject } from '@kubb/schema-json'
import { isOpenApi32 } from '../document/document-version.ts'
import type { Document, MediaTypeObject } from '../document/document.ts'
import { toEventSchema } from './event-stream.ts'

const streamMediaTypes = new Set(['application/jsonl', 'application/x-ndjson', 'application/json-seq', 'text/event-stream'])

/**
 * Returns `true` for a media type read as a stream of items: SSE, JSON Lines, a `+json-seq` sequence, or any media type that declares `itemSchema`.
 */
export function isStream(contentType: string, mediaType: MediaTypeObject | undefined): boolean {
  const baseType = ast.mediaType.getBase(contentType)
  const streamed = streamMediaTypes.has(baseType) || (baseType.startsWith('application/') && baseType.endsWith('+json-seq'))
  return streamed || mediaType?.itemSchema !== undefined
}

/**
 * Whether the media type is `text/event-stream`, with or without parameters.
 */
export function isEventStream(contentType: string): boolean {
  return ast.mediaType.getBase(contentType) === 'text/event-stream'
}

/**
 * Returns the raw item schema: `itemSchema`, or `schema` on `text/event-stream` as 3.0 and 3.1 documents write one event.
 * `true` is the JSON Schema boolean that accepts any item.
 */
export function getItemSchema({
  contentType,
  mediaType,
  refs,
  document,
}: {
  contentType: string
  mediaType: MediaTypeObject | undefined
  refs: Refs
  document: Document
}): SchemaObject | ReferenceObject | true | undefined {
  if (!mediaType || !isStream(contentType, mediaType)) return undefined
  // Below 3.2 there is no `itemSchema`, so `schema` on an event stream is the event by convention; from 3.2 it is the whole stream.
  const raw = mediaType.itemSchema ?? (isEventStream(contentType) && !isOpenApi32(document) ? mediaType.schema : undefined)
  if (!raw) return undefined

  return raw !== true && isEventStream(contentType) ? toEventSchema(raw, refs) : raw
}
