import { escapePointerToken, isObject } from '@internals/utils'
import type { ast } from '@kubb/kit'
import {
  collectSiblingProperties,
  isReference,
  isSchema,
  metaDataKeys,
  pickExtensions,
  type ReferenceObject,
  type Refs,
  type SchemaObject,
} from '@kubb/schema-json'
import { isJsonMimeType } from './mime-type.ts'
import { scanSchema } from '../schema/schema-diagnostics.ts'
import type { Document, EncodingObject, ExampleObject, MediaTypeObject } from '../document/document.ts'
import { getItemShape } from './event-stream.ts'
import { getItemSchema, isEventStream, isStream } from './stream.ts'

/**
 * Keywords that only annotate a schema. A schema with nothing else does not constrain the value.
 */
const annotationKeywords = new Set([...metaDataKeys, 'externalDocs'])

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

  return { ...(isSchema(schema) ? schema : undefined), type: 'string', contentMediaType: 'application/octet-stream' }
}

const PARAMETER_STYLES: ReadonlySet<string> = new Set(['matrix', 'label', 'form', 'simple', 'spaceDelimited', 'pipeDelimited', 'deepObject', 'cookie'])

function isParameterStyle(style: string): style is ast.ParameterStyle {
  return PARAMETER_STYLES.has(style)
}

export function pickStyleFields({
  style,
  explode,
  allowReserved,
}: {
  style?: string | undefined
  explode?: boolean | undefined
  allowReserved?: boolean | undefined
}): {
  style?: ast.ParameterStyle
  explode?: boolean
  allowReserved?: boolean
} {
  return {
    ...(style !== undefined && isParameterStyle(style) ? { style } : {}),
    ...(explode !== undefined ? { explode } : {}),
    ...(allowReserved !== undefined ? { allowReserved } : {}),
  }
}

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

/**
 * The examples of a media type or a parameter. Named `examples` win over a single `example`.
 */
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
 * Returns the media type entry for `contentType`, resolving a `$ref` into `components.mediaTypes`. `undefined` when absent.
 */
export function getMediaType({
  content,
  contentType,
  refs,
}: {
  content: ContentMap
  contentType: string | undefined
  refs: Refs
}): MediaTypeObject | undefined {
  // The document is outside input, so a `null` entry counts as no media type.
  return contentType ? (refs.deref<MediaTypeObject | null>(content?.[contentType]) ?? undefined) : undefined
}

type BodySchemaContext = {
  content: ContentMap
  contentType: string | undefined
  refs: Refs
  document: Document
}

/**
 * Returns the schema for one media type of a `content` map, before its `$ref` is resolved, with the binary fallback
 * for an emptied non-JSON entry. For a stream this is the item schema, so `schema: string` next to `itemSchema` types one item.
 */
function getDeclaredBodySchema({ content, contentType, refs, document }: BodySchemaContext): SchemaObject | boolean | undefined {
  const entry = getMediaType({ content, contentType, refs })
  if (!contentType || !entry) return undefined

  const schema = getItemSchema({ contentType, mediaType: entry, refs, document }) ?? entry.schema
  // A declared `itemSchema`, even an empty one, is a schema of its own and not an emptied binary entry.
  const binary = entry.itemSchema ? undefined : getBinaryFallbackSchema(contentType, schema)
  // The document is outside input, so a `schema` that is `null` counts as none.
  return binary ?? schema ?? undefined
}

function getStreamField({
  contentType,
  mediaType,
  refs,
  document,
  node,
}: {
  contentType: string
  mediaType: MediaTypeObject | undefined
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

function schemaKeyword(mediaType: MediaTypeObject | undefined): 'itemSchema' | 'schema' {
  return mediaType?.itemSchema ? 'itemSchema' : 'schema'
}

// Follows a `$ref` into `components.mediaTypes`, so a diagnostic lands on the source.
function mediaTypePointer(content: ContentMap, contentType: string, fallback: string): string {
  const entry = content?.[contentType]
  return isReference(entry) ? entry.$ref : fallback
}

export type ReadWriteFlag = 'readOnly' | 'writeOnly'

// Reads the properties of the schema, its `$ref` target and its `allOf` members.
function collectPropertyKeysByFlag({
  schema,
  flag,
  refs,
}: {
  schema: SchemaObject | boolean | undefined
  flag: ReadWriteFlag
  refs: Refs
}): Array<string> | undefined {
  if (schema === undefined || typeof schema === 'boolean') return undefined

  const keys = Object.entries(collectSiblingProperties([schema], refs)).flatMap(([key, prop]) => (hasFlag({ prop, flag, refs }) ? [key] : []))
  return keys.length ? keys : undefined
}

// The flag counts next to a property `$ref` and on its target.
function hasFlag({ prop, flag, refs }: { prop: unknown; flag: ReadWriteFlag; refs: Refs }): boolean {
  if (!isObject(prop)) return false
  if (prop[flag]) return true
  const target = isReference(prop) ? refs.resolve<SchemaObject>(prop.$ref, { report: false }) : undefined
  return !!target?.[flag]
}

export type ContentEntryOptions = {
  content: ContentMap
  contentType: string | undefined
  /**
   * Pointer of the `content` map, used when the media type entry is not a `$ref`.
   */
  contentPointer: string
  /**
   * Properties a request (`readOnly`) or a response (`writeOnly`) leaves out.
   */
  omit: ReadWriteFlag
  refs: Refs
  document: Document
}

export type ContentEntry = Omit<ast.ContentNode, 'kind' | 'contentType'>

/**
 * Builds the fields of a request or response content node for one media type of a `content` map.
 * `parse` turns the body schema into a node, and returning `undefined` drops the entry.
 */
export function parseContentEntry(options: ContentEntryOptions & { parse: (schema: SchemaObject | boolean | undefined) => ast.SchemaNode }): ContentEntry
export function parseContentEntry(
  options: ContentEntryOptions & { parse: (schema: SchemaObject | boolean | undefined) => ast.SchemaNode | undefined },
): ContentEntry | undefined
export function parseContentEntry({
  content,
  contentType,
  contentPointer,
  omit,
  refs,
  document,
  parse,
}: ContentEntryOptions & { parse: (schema: SchemaObject | boolean | undefined) => ast.SchemaNode | undefined }): ContentEntry | undefined {
  const declared = getDeclaredBodySchema({ content, contentType, refs, document })
  // A `false` schema is a schema too, one that matches nothing.
  const schema = declared === undefined ? undefined : refs.derefKeepingRef(declared)
  const node = parse(schema)
  if (!node) return undefined
  const mediaType = getMediaType({ content, contentType, refs })
  if (schema && contentType) {
    scanSchema(node, `${mediaTypePointer(content, contentType, `${contentPointer}/${escapePointerToken(contentType)}`)}/${schemaKeyword(mediaType)}`)
  }

  const keysToOmit = collectPropertyKeysByFlag({ schema: declared, flag: omit, refs })

  return {
    schema: node,
    ...(keysToOmit && { keysToOmit }),
    ...(mediaType && getEncodingFields(mediaType)),
    ...(mediaType && getExamples(mediaType, refs)),
    ...(contentType ? getStreamField({ contentType, mediaType, refs, document, node }) : {}),
    extensions: pickExtensions(mediaType),
  }
}
