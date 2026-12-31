import { isReference, isSchema, readMembers, type ReferenceObject, type Refs, type SchemaObject } from '@kubb/schema-json'
import { isJsonMimeType } from './mime-type.ts'

/**
 * Replaces a `data` string that holds JSON with its `contentSchema`, so the event reads as parsed.
 */
function withParsedData(schema: SchemaObject, refs: Refs): SchemaObject {
  const data: unknown = schema.properties?.data
  const inline = isSchema(data) && !isReference(data) ? data : undefined
  const resolved = isReference(data) ? refs.resolve<SchemaObject>(data.$ref, { report: false }) : inline
  if (!resolved?.contentSchema || !resolved.contentMediaType || !isJsonMimeType(resolved.contentMediaType)) return schema

  const parsed = { ...schema, properties: { ...schema.properties, data: resolved.contentSchema } }
  return parsed as SchemaObject
}

/**
 * Inlines a `$ref` event whose JSON `data` string needs its `contentSchema`, so the shared component keeps `data` as a string elsewhere.
 */
function withParsedRef(schema: ReferenceObject, refs: Refs): SchemaObject | ReferenceObject {
  const resolved = refs.resolve<SchemaObject | ReferenceObject>(schema.$ref, { report: false })
  if (!resolved || isReference(resolved)) return schema
  const parsed = withParsedData(resolved, refs)
  return parsed === resolved ? schema : parsed
}

/**
 * Keywords next to `$ref` that only annotate it, so a reference that carries nothing else stays a reference.
 */
const REF_ANNOTATIONS = new Set(['$ref', 'summary', 'description', '$comment'])

/**
 * Applies `extra` on top of `base` the way JSON Schema does: `properties` and `required` add up, other keywords of `extra` win.
 */
function mergeSchemas(base: Pick<SchemaObject, 'properties' | 'required'>, extra: SchemaObject): SchemaObject {
  const required = [...new Set([...(Array.isArray(base.required) ? base.required : []), ...(Array.isArray(extra.required) ? extra.required : [])])]
  const merged = { type: 'object', ...base, ...extra, properties: { ...base.properties, ...extra.properties }, ...(required.length ? { required } : {}) }
  return merged as SchemaObject
}

/**
 * Reads a `$ref` event. Keywords next to the `$ref` apply to the referenced schema.
 */
function toReferencedEvent(schema: ReferenceObject, refs: Refs): SchemaObject | ReferenceObject {
  const siblings = Object.fromEntries(Object.entries(schema).filter(([key]) => !REF_ANNOTATIONS.has(key)))
  if (!Object.keys(siblings).length) return withParsedRef(schema, refs)
  const resolved = refs.resolve<SchemaObject>(schema.$ref, { report: false })

  return resolved ? toEventSchema(mergeSchemas(resolved, siblings), refs) : withParsedRef(schema, refs)
}

/**
 * Reads a `oneOf` or `anyOf` with one member per event. Shared `properties` merge into each member.
 */
function toEventUnion({ schema, key, refs }: { schema: SchemaObject; key: 'oneOf' | 'anyOf'; refs: Refs }): SchemaObject {
  const declared: unknown = schema[key]
  // A boolean member stays in the union: `true` allows any event, within the shared properties.
  const members = Array.isArray(declared) ? declared.filter((member) => isSchema(member) || typeof member === 'boolean') : []
  const { properties, required, ...rest } = schema
  // Shared properties cannot move into a `$ref` member, so they only merge when every member is inline.
  const merge = !!properties && !members.some(isReference)
  const events = members.map((member) => {
    if (typeof member === 'boolean') return merge && member ? withParsedData(mergeSchemas({ properties, required }, {}), refs) : member
    if (isReference(member)) return withParsedRef(member, refs)
    return withParsedData(merge ? mergeSchemas({ properties, required }, member) : member, refs)
  })

  const event = { ...(merge ? rest : schema), [key]: events }
  return event
}

/**
 * Normalizes the OpenAPI 3.2 `text/event-stream` item schema into one schema per event. A JSON `data` string becomes its `contentSchema`.
 */
export function toEventSchema(schema: SchemaObject | ReferenceObject, refs: Refs): SchemaObject | ReferenceObject {
  if (isReference(schema)) return toReferencedEvent(schema, refs)
  if (schema.oneOf?.length) return toEventUnion({ schema, key: 'oneOf', refs })
  if (schema.anyOf?.length) return toEventUnion({ schema, key: 'anyOf', refs })

  return withParsedData(schema, refs)
}

const SSE_FIELDS: ReadonlySet<string> = new Set(['event', 'id', 'retry', 'data'])

/**
 * Property names of the schema and its `allOf` members, following `$ref`s, as one combined object declares them.
 */
function collectFields(schema: SchemaObject | ReferenceObject, refs: Refs, seen: Set<string>): Array<string> {
  if (isReference(schema)) {
    if (seen.has(schema.$ref)) return []
    seen.add(schema.$ref)
    const resolved = refs.resolve<SchemaObject | ReferenceObject>(schema.$ref, { report: false })
    return resolved ? collectFields(resolved, refs, seen) : []
  }
  return [...Object.keys(schema.properties ?? {}), ...readMembers(schema, 'allOf').flatMap((member) => collectFields(member, refs, seen))]
}

/**
 * Whether the schema, following `$ref`s, or a `oneOf`/`anyOf` member of it is a whole Server-Sent Event: its combined
 * `allOf` fields declare `data`, or `event` with no field an event cannot carry. An `event` next to fields such as
 * `planet` is the payload's own property, sent as JSON in the `data:` line.
 */
function declaresEventFields(schema: SchemaObject | ReferenceObject, refs: Refs, seen: Set<string>): boolean {
  if (isReference(schema)) {
    if (seen.has(schema.$ref)) return false
    seen.add(schema.$ref)
    const resolved = refs.resolve<SchemaObject | ReferenceObject>(schema.$ref, { report: false })
    return !!resolved && declaresEventFields(resolved, refs, seen)
  }
  const fields = collectFields(schema, refs, new Set(seen))
  if (fields.includes('data')) return true
  if (fields.includes('event')) return fields.every((field) => SSE_FIELDS.has(field))

  const members = [...readMembers(schema, 'oneOf'), ...readMembers(schema, 'anyOf')]
  return members.some((member) => declaresEventFields(member, refs, seen))
}

/**
 * Returns `'event'` when the item is a whole event, directly or in a composition member (see `declaresEventFields`), else `'data'`.
 */
export function getItemShape(schema: SchemaObject | ReferenceObject | true, refs: Refs): 'event' | 'data' {
  return schema !== true && declaresEventFields(schema, refs, new Set()) ? 'event' : 'data'
}
