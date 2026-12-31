import { createRenamer, escapePointerToken, memo } from '@internals/utils'
import { pascalCase } from '@kubb/core'
import { isReference, type Refs, type SchemaObject } from '@kubb/schema-json'
import type { ContentType, Document } from '../document/document.ts'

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
 * The three component sections Kubb reads schemas from.
 */
type SchemaSourceMode = 'schemas' | 'responses' | 'requestBodies'

/**
 * A schema annotated with its component section source and original name. `getSchemas` uses this
 * to resolve name collisions across sources.
 */
type SchemaWithMetadata = {
  schema: SchemaObject
  source: SchemaSourceMode
  originalName: string
  /**
   * The `$ref` target of the entry, which keys `renames`.
   */
  ref: string
  /**
   * Where the schema itself sits, when that differs from `ref`, as for a response's `content` schema.
   */
  pointer?: string
  nested?: boolean
}

export type Component = {
  name: string
  schema: SchemaObject
  /**
   * The JSON pointer the schema was read from.
   */
  pointer: string
}

export type GetSchemasResult = {
  components: Array<Component>
  /**
   * Maps nested schema pointers and collision-renamed component pointers to the unique
   * component names. Components with their original names and no nested definitions are
   * not recorded.
   */
  renames: Map<string, string>
}

/**
 * Extracts the inline schema from a media-type `content` map, with the media type it sits under.
 *
 * Prefers `preferredContentType` when given, otherwise uses the first key in the map.
 * Returns `null` when `content` is absent, the schema is missing, or the schema is a `$ref`.
 *
 * @example
 * ```ts
 * extractSchemaFromContent(operation.content, 'application/json')
 * // { schema: SchemaObject, contentType: 'application/json' } | null
 * ```
 */
function extractSchemaFromContent(
  content: Record<string, unknown> | undefined,
  preferredContentType?: ContentType,
): { schema: SchemaObject; contentType: string } | null {
  if (!content) return null

  const firstContentType = Object.keys(content)[0] ?? 'application/json'
  const targetContentType = preferredContentType ?? firstContentType
  const contentSchema = content[targetContentType] as { schema?: SchemaObject } | undefined
  const schema = contentSchema?.schema

  if (!schema || isReference(schema)) return null
  return { schema, contentType: targetContentType }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Walks a schema tree and collects the names of all `#/components/schemas/<name>` `$ref`s.
 */
function* collectRefs(schema: unknown, renames: Map<string, string>): Generator<string, void, undefined> {
  if (!schema || typeof schema !== 'object') return

  for (const key in schema) {
    const value = (schema as Record<string, unknown>)[key]
    if (key !== '$ref' || typeof value !== 'string') {
      yield* collectRefs(value, renames)
      continue
    }
    if (!value.startsWith(SCHEMA_REF_PREFIX)) continue
    const name = renames.get(value) ?? value.slice(SCHEMA_REF_PREFIX.length)
    if (name) yield name
  }
}

const schemaChildKeywords = [
  'additionalProperties',
  'allOf',
  'anyOf',
  'contains',
  'contentSchema',
  'else',
  'if',
  'items',
  'not',
  'oneOf',
  'patternProperties',
  'prefixItems',
  'properties',
  'propertyNames',
  'then',
] as const

type Location = { schema: unknown; pointer: string }

/** Lists the entries of a map such as `$defs` or `properties`, or of a list such as `allOf`, each with its own pointer. */
function getEntries(value: unknown, pointer: string): Array<Location & { key: string }> {
  if (!value || typeof value !== 'object') return []

  return Object.entries(value).map(([key, schema]) => ({ key, schema, pointer: `${pointer}/${escapePointerToken(key)}` }))
}

/** Lists the schemas directly inside `schema`. It reads schema keywords only, never examples, defaults or other data. */
function getChildSchemas(schema: Record<string, unknown>, pointer: string): Array<Location> {
  return schemaChildKeywords.flatMap((keyword): Array<Location> => {
    const child = schema[keyword]
    if (!child) return []
    const childPointer = `${pointer}/${keyword}`
    const holdsSchemas = Array.isArray(child) || keyword === 'properties' || keyword === 'patternProperties'

    return holdsSchemas ? getEntries(child, childPointer) : [{ schema: child, pointer: childPointer }]
  })
}

/** Collects every `$defs` and `definitions` entry in a schema, at any depth. The name of an entry starts with the name of its parent. */
function collectNestedDefinitions({ schema, pointer, name }: Location & { name: string }): Array<{ schema: SchemaObject; ref: string; originalName: string }> {
  if (!isObject(schema)) return []

  const definitions = (['$defs', 'definitions'] as const)
    .filter((keyword) => isObject(schema[keyword]))
    .flatMap((keyword) => getEntries(schema[keyword], `${pointer}/${keyword}`))
    .filter((entry) => isObject(entry.schema))
    .flatMap((entry) => {
      const originalName = `${name}_${entry.key}`
      const nested = collectNestedDefinitions({ schema: entry.schema, pointer: entry.pointer, name: originalName })
      return [{ schema: entry.schema as SchemaObject, ref: entry.pointer, originalName }].concat(nested)
    })

  return [...definitions, ...getChildSchemas(schema, pointer).flatMap((child) => collectNestedDefinitions({ ...child, name }))]
}

/**
 * Returns the components topologically sorted by `$ref` dependency.
 *
 * A referenced component comes before the ones that depend on it, so code generators
 * can emit types in the correct order. Cycles are silently skipped.
 */
function sortComponents(components: Array<Component>, renames: Map<string, string>): Array<Component> {
  const byName = new Map(components.map((component) => [component.name, component]))
  const seen = new Set<Component>()
  const sorted: Array<Component> = []

  function visit(component: Component | undefined) {
    if (!component || seen.has(component)) return
    seen.add(component)
    for (const name of collectRefs(component.schema, renames)) visit(byName.get(name))
    sorted.push(component)
  }

  for (const component of components) visit(component)
  return sorted
}

const semanticSuffixes: Record<SchemaSourceMode, string> = {
  schemas: 'Schema',
  responses: 'Response',
  requestBodies: 'Request',
}

/**
 * Follows a `$ref` to the schema it ends at. Keywords next to a `$ref` apply together with its target,
 * so they stay on a one-member `allOf` around it.
 */
function inlineRef(schema: SchemaObject, refs: Refs, seen = new Set<string>()): SchemaObject {
  if (!isReference(schema) || seen.has(schema.$ref)) return schema
  const { $ref, ...siblings } = schema
  const resolved = refs.resolve<SchemaObject>($ref)
  if (!resolved) return schema
  const target = inlineRef(resolved, refs, seen.add($ref))
  if (!Object.keys(siblings).length) return target
  const own = 'allOf' in siblings && Array.isArray(siblings.allOf) ? siblings.allOf : []
  const wrapped = { ...siblings, allOf: [...own, target] }

  return wrapped
}

/**
 * Replaces a `$ref` schema with its target. A plain `$ref` to another `$ref` stays as it is, so the parser reads it as an alias.
 */
function resolveSchemaRef(schema: SchemaObject, refs: Refs): SchemaObject {
  if (!isReference(schema)) return schema
  if (Object.keys(schema).length > 1) return inlineRef(schema, refs)
  const resolved = refs.resolve<SchemaObject>(schema.$ref)
  return resolved && !isReference(resolved) ? resolved : schema
}

/** Lists the entries of `components.schemas`, each followed by the definitions nested in it. */
function listSchemas(document: Document, refs: Refs): Array<SchemaWithMetadata> {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>

  return Object.entries(schemas).flatMap(([name, schema]) => {
    const ref = `#/components/schemas/${escapePointerToken(name)}`
    const nested = collectNestedDefinitions({ schema, pointer: ref, name })
    const component: SchemaWithMetadata = { schema: resolveSchemaRef(schema, refs), source: 'schemas', originalName: name, ref }
    return [component].concat(nested.map((definition) => Object.assign(definition, { source: 'schemas' as const, nested: true })))
  })
}

/** Lists the inline schemas in the content of `components.responses` or `components.requestBodies`. */
function listContentSchemas({
  document,
  source,
  contentType,
  refs,
}: {
  document: Document
  source: 'responses' | 'requestBodies'
  contentType: ContentType | undefined
  refs: Refs
}): Array<SchemaWithMetadata> {
  return Object.entries(document.components?.[source] ?? {}).flatMap(([name, item]) => {
    const extracted = extractSchemaFromContent((item as { content?: Record<string, unknown> }).content, contentType)
    if (!extracted) return []
    const ref = `#/components/${source}/${escapePointerToken(name)}`
    const pointer = `${ref}/content/${escapePointerToken(extracted.contentType)}/schema`
    return [{ schema: resolveSchemaRef(extracted.schema, refs), source, originalName: name, ref, pointer }]
  })
}

/**
 * Gives every schema a unique name. Names are compared in PascalCase, the form the generated identifiers use.
 */
function nameComponents(schemas: Array<SchemaWithMetadata>): GetSchemasResult {
  const groups = memo.create<string, Array<SchemaWithMetadata>>()
  for (const item of schemas) memo(groups, pascalCase(item.originalName), () => []).push(item)

  const components: Array<Component> = []
  const renames = new Map<string, string>()
  // Every original name is reserved up front, so a suffixed name never takes one that a later group keeps.
  const names = createRenamer()
  for (const name of groups.keys()) names.reserve({ name })

  for (const items of groups.values()) {
    const hasMultipleSources = new Set(items.map((item) => item.source)).size > 1

    items.forEach((item, index) => {
      // A collision across sources gets a semantic suffix, within one source a numeric one, counting up while taken.
      const name = hasMultipleSources ? item.originalName + semanticSuffixes[item.source] : item.originalName
      const uniqueName = !hasMultipleSources && !index ? name : names.assign({ name, emits: pascalCase })
      components.push({ name: uniqueName, schema: item.schema, pointer: item.pointer ?? item.ref })
      if (uniqueName !== item.originalName || item.nested) renames.set(item.ref, uniqueName)
    })
  }

  return { components, renames }
}

/**
 * Collects component schemas from one or more sources and resolves name collisions.
 *
 * Sources default to `['schemas', 'requestBodies', 'responses']`. Returned components are
 * topologically sorted by `$ref` dependency so generators emit types in the correct order.
 *
 * When two or more schemas normalize to the same PascalCase name:
 * - Same source → numeric suffix (`2`, `3`, …).
 * - Different sources → semantic suffix (`Schema`, `Response`, `Request`).
 *
 * @example
 * ```ts
 * const { components, renames } = getSchemas(document, { contentType: 'application/json' }, refs)
 * ```
 */
export function getSchemas(document: Document, { contentType }: { contentType?: ContentType | undefined }, refs: Refs): GetSchemasResult {
  const { components, renames } = nameComponents([
    ...listSchemas(document, refs),
    ...listContentSchemas({ document, source: 'responses', contentType, refs }),
    ...listContentSchemas({ document, source: 'requestBodies', contentType, refs }),
  ])

  return { components: sortComponents(components, renames), renames }
}
