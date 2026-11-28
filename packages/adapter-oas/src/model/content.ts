import { escapePointerToken } from '@internals/utils'
import type { ast } from '@kubb/kit'
import { collectSiblingProperties } from '../emit/converters/composition.ts'
import { getBinaryFallbackSchema, isReference, pickExtensions } from '../oas.ts'
import type { Refs } from '../refs.ts'
import { scanSchema } from '../schemaDiagnostics.ts'
import type { Document, EncodingObject, ExampleObject, MediaTypeObject, ReferenceObject, SchemaObject } from '../types.ts'
import { getItemSchema, getItemShape, isEventStream, isStream } from './mediaType.ts'

const PARAMETER_STYLES = new Set(['matrix', 'label', 'form', 'simple', 'spaceDelimited', 'pipeDelimited', 'deepObject', 'cookie'])

/** The style fields of a parameter or an encoding entry, keeping only a `style` the spec defines. */
export function pickStyleFields({ style, explode, allowReserved }: { style?: string; explode?: boolean; allowReserved?: boolean }): {
  style?: ast.ParameterStyle
  explode?: boolean
  allowReserved?: boolean
} {
  return {
    ...(style !== undefined && PARAMETER_STYLES.has(style) ? { style: style as ast.ParameterStyle } : {}),
    ...(explode !== undefined ? { explode } : {}),
    ...(allowReserved !== undefined ? { allowReserved } : {}),
  }
}

/** The `encoding`, `prefixEncoding` and `itemEncoding` fields of a media type or an encoding entry, without empty entries. */
export function getEncodingFields({
  encoding,
  prefixEncoding,
  itemEncoding,
}: Pick<EncodingObject, 'encoding' | 'prefixEncoding' | 'itemEncoding'>): Pick<ast.EncodingNode, 'encoding' | 'prefixEncoding' | 'itemEncoding'> {
  const entries = Object.entries(encoding ?? {}).flatMap(([property, entry]) => {
    const node = toEncodingNode(entry)
    return Object.keys(node).length ? [[property, node] as const] : []
  })
  const item = itemEncoding && toEncodingNode(itemEncoding)

  return {
    ...(entries.length && { encoding: Object.fromEntries(entries) }),
    // Entries keep their position, so an empty one still stands for its part.
    ...(prefixEncoding?.length && { prefixEncoding: prefixEncoding.map(toEncodingNode) }),
    ...(item && Object.keys(item).length && { itemEncoding: item }),
  }
}

function toEncodingNode({ contentType, encoding, prefixEncoding, itemEncoding, ...rest }: EncodingObject): ast.EncodingNode {
  return {
    ...(contentType !== undefined && { contentType }),
    ...pickStyleFields(rest),
    ...getEncodingFields({ encoding, prefixEncoding, itemEncoding }),
  }
}

/** The examples of a media type or a parameter. Named `examples` win over a single `example`. */
export function getExamples({ example, examples }: { example?: unknown; examples?: Record<string, unknown> }, refs: Refs): Pick<ast.ContentNode, 'examples'> {
  const named = Object.entries(examples ?? {}).flatMap(([name, entry]) => {
    const resolved = refs.deref<ExampleObject>(entry)
    if (!resolved) return []
    const { summary, description, dataValue, value, serializedValue } = resolved
    const data = dataValue !== undefined ? dataValue : value
    return [
      {
        name,
        ...(typeof summary === 'string' && { summary }),
        ...(typeof description === 'string' && { description }),
        ...(data !== undefined && { value: data }),
        ...(typeof serializedValue === 'string' && { serializedValue }),
      },
    ]
  })
  if (named.length) return { examples: named }

  return example !== undefined ? { examples: [{ value: example }] } : {}
}

export type ContentMap = Record<string, MediaTypeObject | ReferenceObject> | undefined

/**
 * Returns the media type entry for `contentType`, resolving a `$ref` into `components.mediaTypes`. `null` when absent.
 */
export function getMediaType({ content, contentType, refs }: { content: ContentMap; contentType: string | undefined; refs: Refs }): MediaTypeObject | null {
  return contentType ? refs.deref<MediaTypeObject>(content?.[contentType]) : null
}

/**
 * Returns the schema for one media type of a `content` map, with the binary fallback for an emptied non-JSON
 * entry. For a stream this is the item schema, so `schema: string` next to `itemSchema` types one item.
 */
function getBodySchema({
  content,
  contentType,
  refs,
  document,
}: {
  content: ContentMap
  contentType: string | undefined
  refs: Refs
  document: Document
}): SchemaObject | null {
  const entry = getMediaType({ content, contentType, refs })
  if (!contentType || !entry) return null

  const schema = getItemSchema({ contentType, mediaType: entry, refs, document }) ?? entry.schema
  // A declared `itemSchema`, even an empty one, is a schema of its own and not an emptied binary entry.
  const binary = entry.itemSchema ? undefined : getBinaryFallbackSchema(contentType, schema)
  if (binary) return binary

  return schema ? refs.derefKeepingRef(schema as SchemaObject) : null
}

/** The `stream` field of a content node, set when the media type is a stream. `node` is the parsed item schema. */
function getStreamField({
  contentType,
  mediaType,
  refs,
  document,
  node,
}: {
  contentType: string
  mediaType: MediaTypeObject | null
  refs: Refs
  document: Document
  node: ast.SchemaNode
}): Pick<ast.ContentNode, 'stream'> {
  if (!isStream(contentType, mediaType)) return {}
  const raw = getItemSchema({ contentType, mediaType, refs, document })

  return {
    stream: {
      ...(raw ? { schema: node } : {}),
      ...(raw && isEventStream(contentType) ? { shape: getItemShape(raw, refs) } : {}),
    },
  }
}

/** The media type keyword the body schema was read from, for the diagnostic pointer. */
function schemaKeyword(mediaType: MediaTypeObject | null): 'itemSchema' | 'schema' {
  return mediaType?.itemSchema ? 'itemSchema' : 'schema'
}

/** Pointer of a media type entry, following a `$ref` into `components.mediaTypes` so a diagnostic lands on the source. */
function mediaTypePointer(content: ContentMap, contentType: string, fallback: string): string {
  const entry = content?.[contentType]
  return isReference(entry) ? entry.$ref : fallback
}

/**
 * Property names whose schema has a truthy `readOnly` or `writeOnly` flag. Properties come from the schema,
 * its `$ref` and its `allOf` members, and a property `$ref` counts when the flag sits next to it or on its target.
 */
function collectPropertyKeysByFlag(schema: SchemaObject | null, flag: 'readOnly' | 'writeOnly', refs: Refs): Array<string> | null {
  if (!schema) return null

  const keys: Array<string> = []
  for (const [key, prop] of Object.entries(collectSiblingProperties([schema], refs))) {
    if (!prop || typeof prop !== 'object') continue
    const target = isReference(prop) ? refs.resolve<SchemaObject>(prop.$ref, { report: false }) : null
    if ((prop as Record<string, unknown>)[flag] || (target && typeof target === 'object' && target[flag])) {
      keys.push(key)
    }
  }
  return keys.length ? keys : null
}

export type ContentEntryOptions = {
  content: ContentMap
  contentType: string | undefined
  /** Pointer of the `content` map, used when the media type entry is not a `$ref`. */
  contentPointer: string
  /** Properties a request (`readOnly`) or a response (`writeOnly`) leaves out. */
  omit: 'readOnly' | 'writeOnly'
  refs: Refs
  document: Document
}

export type ContentEntry = Omit<ast.ContentNode, 'kind' | 'contentType'>

/**
 * Builds the fields of a request or response content node for one media type of a `content` map: the parsed
 * schema, the properties to omit, encoding, examples, the stream item, and extensions. `parse` turns the body
 * schema into a node, and returning `null` drops the entry. The schema is scanned at its source pointer.
 */
export function parseContentEntry(options: ContentEntryOptions & { parse: (schema: SchemaObject | null) => ast.SchemaNode }): ContentEntry
export function parseContentEntry(options: ContentEntryOptions & { parse: (schema: SchemaObject | null) => ast.SchemaNode | null }): ContentEntry | null
export function parseContentEntry({
  content,
  contentType,
  contentPointer,
  omit,
  refs,
  document,
  parse,
}: ContentEntryOptions & { parse: (schema: SchemaObject | null) => ast.SchemaNode | null }): ContentEntry | null {
  const schema = getBodySchema({ content, contentType, refs, document })
  const node = parse(schema)
  if (!node) return null
  const mediaType = getMediaType({ content, contentType, refs })
  if (schema && contentType) {
    scanSchema(node, `${mediaTypePointer(content, contentType, `${contentPointer}/${escapePointerToken(contentType)}`)}/${schemaKeyword(mediaType)}`)
  }

  return {
    schema: node,
    keysToOmit: collectPropertyKeysByFlag(schema, omit, refs),
    ...(mediaType && getEncodingFields(mediaType)),
    ...(mediaType && getExamples(mediaType, refs)),
    ...(contentType ? getStreamField({ contentType, mediaType, refs, document, node }) : {}),
    extensions: pickExtensions(mediaType),
  }
}
