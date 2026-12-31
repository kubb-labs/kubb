import { escapePointerToken, unescapePointerToken } from '@internals/utils'
import { upgradeFromThreeToThreeOne } from '@scalar/openapi-upgrader/3.0-to-3.1'

type Node = Record<string, unknown>

/**
 * What the walk knows about the path of the node it is on. Each field is the answer to a question the upgrade asks
 * about a path, kept up to date one segment at a time instead of being worked out from the whole path at every node.
 */
type Position = {
  /** The path is inside a Schema Object. */
  schema: boolean
  /** How many of the next segments are names the author chose, while looking for a schema keyword. */
  userKeys: number
  /** How many of the next segments name OpenAPI objects, such as a path, a status code or a media type. */
  nameLevels: number
  /** A schema started above, so no later segment names an OpenAPI object. */
  namesEnded: boolean
  /** `nameLevels` of the parent path. */
  parentNameLevels: number
  /** The node is a map of named subschemas, such as `properties`. Also kept for the two paths above. */
  namedMap: boolean
  namedMap1: boolean
  namedMap2: boolean
  /** The path is inside an `x-` extension. */
  extension: boolean
  /** The path is inside a value, such as an `example`, a `default` or an `enum`. */
  data: boolean
  /** The path is inside an `examples` map. */
  examplesMap: boolean
  /** The node is a Schema Object whose keys are keywords. Also kept for the two paths above. */
  schemaObject: boolean
  schemaObject1: boolean
  schemaObject2: boolean
  /** The last three segments of the path, and the first. */
  last: string | undefined
  last2: string | undefined
  last3: string | undefined
  first: string | undefined
}

/** One segment added to the path of `parent`, whose length is `depth`. */
type Step = { parent: Position; depth: number; segment: string }

type Composition = { base: unknown; keywords: Array<string>; unwrapAllOf: boolean }

const schemaSegments = new Set(['properties', 'items', 'allOf', 'anyOf', 'oneOf', 'not', 'additionalProperties', 'schema', 'schemas'])

const userKeyedMaps = new Set([
  'paths',
  'webhooks',
  'responses',
  'content',
  'headers',
  'examples',
  'links',
  'encoding',
  'variables',
  'parameters',
  'requestBodies',
  'securitySchemes',
  'pathItems',
  'scopes',
])

const namedSchemaMaps = new Set(['properties', 'patternProperties', '$defs', 'definitions'])

const dataKeywords = new Set(['example', 'default', 'const', 'enum'])

// Keywords that only describe a schema. A union member made of these and `nullable` constrains nothing else.
const annotationKeywords = new Set(['title', 'description', 'deprecated', 'default', 'example', 'examples', 'externalDocs', 'readOnly', 'writeOnly'])

const compositionKeywords = ['allOf', 'anyOf', 'oneOf']

const arrayIndex = /^\d+$/

function createRoot(): Position {
  return {
    schema: false,
    userKeys: 0,
    nameLevels: 0,
    namesEnded: false,
    parentNameLevels: 0,
    namedMap: false,
    namedMap1: false,
    namedMap2: false,
    extension: false,
    data: false,
    examplesMap: false,
    schemaObject: false,
    schemaObject1: false,
    schemaObject2: false,
    last: undefined,
    last2: undefined,
    last3: undefined,
    first: undefined,
  }
}

function isPlainNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// The maps of names where an `x-` key is an extension: the Paths Object, an operation's Responses Object, and the
// expressions of a callback.
function takesExtensions({ parent, depth }: Pick<Step, 'parent' | 'depth'>): boolean {
  if (parent.nameLevels === 1 && parent.parentNameLevels === 2) return true
  if (parent.last === 'paths') return depth === 1
  if (parent.last !== 'responses') return false

  return depth > 2 || (depth === 2 && parent.first !== 'components')
}

// A segment under a map of OpenAPI names is a name, unless it is an `x-` key where the map takes extensions.
function isObjectName({ parent, depth, segment }: Step): boolean {
  if (parent.nameLevels === 0) return false
  if (!segment.startsWith('x-')) return true

  return !takesExtensions({ parent, depth })
}

function userKeysAfter(segment: string): number {
  if (segment === 'callbacks') return 2

  return userKeyedMaps.has(segment) ? 1 : 0
}

function nameLevelsAfter({ segment, depth }: { segment: string; depth: number }): number {
  if (segment === 'callbacks') return 2
  // The root `x-webhooks` of 3.0 is a map of webhook names, like the `webhooks` it becomes.
  if (depth === 0 && segment === 'x-webhooks') return 1

  return userKeyedMaps.has(segment) || segment === 'schemas' ? 1 : 0
}

// A value held by a data keyword. A `default` response is a response, and a property named like a keyword is a schema.
function startsData({ parent, segment }: { parent: Position; segment: string }): boolean {
  if (segment === 'value') return parent.last2 === 'examples' && !parent.namedMap2
  if (!dataKeywords.has(segment) || parent.namedMap) return false

  return !(segment === 'default' && parent.last === 'responses' && !parent.namedMap1)
}

type Entry = Step & { position: Position }

function startsSchema({ parent, segment }: Pick<Step, 'parent' | 'segment'>): boolean {
  if (parent.schema || parent.userKeys > 0) return false

  return schemaSegments.has(segment) || segment.endsWith('Schema')
}

// While looking for a schema keyword: whether one was found, and how many segments to skip as names first.
function enterSchema({ position, parent, segment }: Entry): void {
  position.schema = parent.schema || startsSchema({ parent, segment })
  position.userKeys = parent.userKeys > 0 ? parent.userKeys - 1 : userKeysAfter(segment)
}

// How many of the next segments name OpenAPI objects. A schema above ends that for good.
function enterNames({ position, parent, depth, segment }: Entry): void {
  const namesEnded = parent.namesEnded || (parent.nameLevels === 0 && parent.schema)
  const nameLevels = parent.nameLevels > 0 ? parent.nameLevels - 1 : nameLevelsAfter({ segment, depth })

  position.namesEnded = namesEnded
  position.nameLevels = namesEnded ? 0 : nameLevels
  position.parentNameLevels = parent.nameLevels
}

function isNamedMap({ parent, segment }: Pick<Step, 'parent' | 'segment'>): boolean {
  if (segment === 'schemas' && parent.last === 'components') return true

  return namedSchemaMaps.has(segment) && !parent.namedMap
}

function isExamplesMap({ parent, depth, segment }: Step): boolean {
  if (segment !== 'examples' || depth === 0) return false

  return !parent.namedMap && parent.nameLevels === 0
}

// What the segment starts when it is a keyword and not a name: a map of subschemas, an extension, or a value.
function enterKeyword({ position, parent, depth, segment }: Entry): void {
  const isName = isObjectName({ parent, depth, segment })
  const isExtension = !isName && !parent.namedMap && segment.startsWith('x-')

  position.namedMap = !isName && isNamedMap({ parent, segment })
  position.extension = parent.extension || isExtension
  position.data = parent.data || (!isName && startsData({ parent, segment }))
  position.examplesMap = parent.examplesMap || isExamplesMap({ parent, depth, segment })
}

// The answers and segments of the paths above, which a few rules look back at.
function enterHistory({ position, parent, depth, segment }: Entry): void {
  position.namedMap1 = parent.namedMap
  position.namedMap2 = parent.namedMap1
  position.schemaObject1 = parent.schemaObject
  position.schemaObject2 = parent.schemaObject1
  position.last = segment
  position.last2 = parent.last
  position.last3 = parent.last2
  position.first = depth === 0 ? segment : parent.first
}

// Fills `position` with the path of `parent` plus `segment`. `depth` is the length of the parent path.
function enter(entry: Entry): void {
  const { position } = entry

  enterSchema(entry)
  enterNames(entry)
  enterKeyword(entry)
  enterHistory(entry)
  position.schemaObject = position.schema && !position.namedMap && !position.extension
}

// Copies a value the upgrade does not read, in the shape the walk copies everything else: an array inside an array stays shared.
function copyOpaque(node: Node): Node {
  const result = { ...node }
  for (const key of Object.keys(node)) {
    const value = node[key]
    if (typeof value !== 'object' || value === null) continue
    result[key] = Array.isArray(value) ? value.map((item: unknown) => (isPlainNode(item) ? copyOpaque(item) : item)) : copyOpaque(value as Node)
  }

  return result
}

function canBeNullableComposition(schema: Node): boolean {
  return schema.nullable === true && schema.type === undefined && typeof schema.$ref !== 'string'
}

// A nullable schema without a `type` that is an `allOf`, `anyOf` or `oneOf`, and what its `anyOf` with `null` wraps.
function getNullableComposition(schema: Node): Composition | undefined {
  if (!canBeNullableComposition(schema)) return undefined
  const keywords = compositionKeywords.filter((keyword) => Array.isArray(schema[keyword]))
  if (keywords.length === 0) return undefined

  const composition = Object.fromEntries(compositionKeywords.filter((keyword) => schema[keyword] !== undefined).map((keyword) => [keyword, schema[keyword]]))
  const { allOf } = schema
  const unwrapAllOf = Object.keys(composition).length === 1 && Array.isArray(allOf) && allOf.length === 1

  return { base: unwrapAllOf ? (allOf as Array<unknown>)[0] : composition, keywords, unwrapAllOf }
}

// The type with `null` added. A list of types, which 3.0 does not allow but some documents hold, stays one flat list.
function withNull(type: unknown): Array<unknown> {
  if (!Array.isArray(type)) return [type, 'null']

  return type.includes('null') ? type : [...type, 'null']
}

// Some exporters write a member of a `oneOf` or `anyOf` with only `nullable: true` to mean "or null".
function isNullMember({ schema, position }: { schema: Node; position: Position }): boolean {
  if (!position.schemaObject2 || !arrayIndex.test(position.last ?? '')) return false
  if (position.last2 !== 'oneOf' && position.last2 !== 'anyOf') return false

  return isNullableOnly(schema)
}

function isNullableOnly(schema: Node): boolean {
  return Object.keys(schema).every((key) => key === 'nullable' || annotationKeywords.has(key) || key.startsWith('x-'))
}

// The tokens of a local `#/...` ref, or `undefined` for any other ref and for one with a malformed `%` escape.
function parseLocalRef(ref: string): Array<string> | undefined {
  if (!ref.startsWith('#')) return undefined
  try {
    const pointer = decodeURIComponent(ref.slice(1))
    if (!pointer.startsWith('/')) return undefined

    return pointer
      .replaceAll('%', '%25')
      .split('/')
      .slice(1)
      .map((token) => decodeURI(unescapePointerToken(token)))
  } catch {
    return undefined
  }
}

// A boolean bound turns its `minimum` or `maximum` into the exclusive bound, or goes when there is none to turn.
function migrateBound({ schema, exclusive, bound }: { schema: Node; exclusive: 'exclusiveMinimum' | 'exclusiveMaximum'; bound: 'minimum' | 'maximum' }): void {
  if (typeof schema[exclusive] !== 'boolean') return
  if (!schema[exclusive] || schema[bound] === undefined) {
    delete schema[exclusive]
    return
  }

  schema[exclusive] = schema[bound]
  delete schema[bound]
}

function hasStringType({ type }: Node): boolean {
  return type === 'string' || (Array.isArray(type) && type.includes('string'))
}

// `format: binary` leaves JSON Schema for a media type, and `byte` or `base64` becomes `contentEncoding`.
function migrateFormat({ schema, position }: { schema: Node; position: Position }): Node {
  const { format } = schema
  if ((format !== 'binary' && format !== 'base64' && format !== 'byte') || !hasStringType(schema)) return schema

  const { format: _format, ...rest } = schema
  if (format !== 'binary') return { ...rest, contentEncoding: 'base64' }

  const { type: _type, ...binary } = rest
  // A whole-body schema already has its media type.
  const hasMediaType = position.last === 'schema' && position.last3 === 'content'

  return hasMediaType ? binary : { contentMediaType: 'application/octet-stream', ...binary }
}

/**
 * Upgrades one OpenAPI 3.0 document in a single walk. It keeps a {@link Position} per depth, and the refs to move once
 * every nullable composition is known.
 */
class Upgrader {
  readonly #positions: Array<Position> = [createRoot()]
  // The same paths with the root `x-webhooks` read as `webhooks`, which is how an extension is told from a webhook.
  readonly #webhookPositions: Array<Position> = [createRoot()]
  readonly #segments: Array<string> = []
  readonly #compositions = new Map<string, Composition>()
  // Every object that holds a `$ref` the upgrade may rewrite.
  readonly #refHolders: Array<Node> = []
  readonly #movedRefs = new Map<string, string>()

  upgrade(document: Node): Node {
    const upgraded = this.#walk(document)
    upgraded.openapi = '3.1.1'
    if (this.#compositions.size === 0) return upgraded

    for (const holder of this.#refHolders) holder.$ref = this.#moveRef(holder.$ref as string)

    return upgraded
  }

  get #position(): Position {
    return this.#positions[this.#segments.length]!
  }

  #enter(segment: string): Position {
    const depth = this.#segments.length
    const position = (this.#positions[depth + 1] ??= createRoot())
    enter({ position, parent: this.#positions[depth]!, depth, segment })
    this.#segments.push(segment)
    if (this.#segments[0] !== 'x-webhooks') return position

    const webhookPosition = (this.#webhookPositions[depth + 1] ??= createRoot())
    enter({ position: webhookPosition, parent: this.#webhookPositions[depth]!, depth, segment: depth === 0 ? 'webhooks' : segment })
    position.extension = webhookPosition.extension
    position.schemaObject = position.schema && !position.namedMap && !position.extension

    return position
  }

  #leave(): void {
    this.#segments.pop()
  }

  // Copies `node` with its children upgraded first, then upgrades the copy.
  #walk(node: Node): Node {
    const result = { ...node }
    for (const key of Object.keys(node)) {
      const value = node[key]
      if (typeof value !== 'object' || value === null) continue

      const { data, extension } = this.#enter(key)
      const isOpaque = data || extension
      result[key] = Array.isArray(value) ? this.#walkItems({ items: value, isOpaque }) : isOpaque ? copyOpaque(value as Node) : this.#walk(value as Node)
      this.#leave()
    }

    return this.#migrate(result)
  }

  #walkItems({ items, isOpaque }: { items: Array<unknown>; isOpaque: boolean }): Array<unknown> {
    if (isOpaque) return items.map((item) => (isPlainNode(item) ? copyOpaque(item) : item))

    return items.map((item, index) => {
      if (!isPlainNode(item)) return item

      const { data, extension } = this.#enter(String(index))
      const result = data || extension ? copyOpaque(item) : this.#walk(item)
      this.#leave()

      return result
    })
  }

  #migrate(schema: Node): Node {
    const position = this.#position
    const hasRef = typeof schema.$ref === 'string'
    const refHolder = position.schemaObject ? this.#migrateNullable({ schema, position }) : schema

    migrateBound({ schema, exclusive: 'exclusiveMinimum', bound: 'minimum' })
    migrateBound({ schema, exclusive: 'exclusiveMaximum', bound: 'maximum' })
    this.#migrateExample({ schema, position })
    const migrated = migrateFormat({ schema, position })
    // The format change copies the schema, so a ref it holds itself is now on the copy.
    if (hasRef) this.#refHolders.push(refHolder === schema ? migrated : refHolder)
    if (migrated === schema && this.#segments.length === 0 && schema['x-webhooks'] !== undefined) {
      schema.webhooks = schema['x-webhooks']
      delete schema['x-webhooks']
    }

    return migrated
  }

  // Turns `nullable` into a `null` type or an `anyOf` with `null`. Returns the object that holds the `$ref` afterwards.
  #migrateNullable({ schema, position }: { schema: Node; position: Position }): Node {
    const composition = getNullableComposition(schema)
    if (composition) this.#compositions.set(JSON.stringify(this.#segments), composition)

    const holder = schema.nullable === true ? this.#addNull({ schema, position, composition }) : schema
    // `nullable: false`, and an untyped nullable outside a union, add nothing in 3.1.
    if ('nullable' in schema) delete schema.nullable

    return holder
  }

  #addNull({ schema, position, composition }: { schema: Node; position: Position; composition: Composition | undefined }): Node {
    if (schema.type !== undefined) {
      schema.type = withNull(schema.type)
      return schema
    }
    if (typeof schema.$ref === 'string') {
      const holder = { $ref: schema.$ref }
      schema.anyOf = [holder, { type: 'null' }]
      delete schema.$ref
      return holder
    }
    if (composition) {
      // Sibling constraints and annotations stay outside the union.
      schema.anyOf = [composition.base, { type: 'null' }]
      delete schema.allOf
      delete schema.oneOf
      return schema
    }

    if (isNullMember({ schema, position })) schema.type = 'null'

    return schema
  }

  // A schema lists its `examples`, and any other object names them. A key named `example` in a map of names stays.
  #migrateExample({ schema, position }: { schema: Node; position: Position }): void {
    if (schema.example === undefined || position.examplesMap || position.namedMap || position.nameLevels > 0) return

    schema.examples = position.schema ? [schema.example] : { default: { value: schema.example } }
    delete schema.example
  }

  // The same ref after the nullable compositions on its way moved under `anyOf/0`.
  #moveRef(ref: string): string {
    const known = this.#movedRefs.get(ref)
    if (known !== undefined) return known

    const moved = this.#relocate(ref)
    this.#movedRefs.set(ref, moved)

    return moved
  }

  #relocate(ref: string): string {
    const tokens = parseLocalRef(ref)
    if (!tokens) return ref

    const output: Array<string> = []
    for (let index = 0; index < tokens.length; index++) index += this.#relocateToken({ tokens, index, output })
    const isUnchanged = output.length === tokens.length && output.every((token, index) => token === tokens[index])

    return isUnchanged ? ref : `#/${output.map((token) => encodeURIComponent(escapePointerToken(token))).join('/')}`
  }

  // Adds the token at `index` to `output`, under `anyOf/0` when a nullable composition was wrapped there. Returns how
  // many of the next tokens it used up: the `0` of an `allOf` with one member, which the wrap replaced with that member.
  #relocateToken({ tokens, index, output }: { tokens: Array<string>; index: number; output: Array<string> }): number {
    const keyword = tokens[index]!
    const composition = this.#compositions.get(JSON.stringify(tokens.slice(0, index)))
    if (!composition?.keywords.includes(keyword)) {
      output.push(keyword)
      return 0
    }

    output.push('anyOf', '0')
    if (keyword === 'allOf' && composition.unwrapAllOf && tokens[index + 1] === '0') return 1
    output.push(keyword)

    return 0
  }
}

/**
 * Upgrades an OpenAPI 3.0 document to 3.1 and returns it as a copy. Any other document is returned as passed in.
 *
 * It makes the changes `upgradeFromThreeToThreeOne` of `@scalar/openapi-upgrader` makes, in one walk that tracks where it
 * is, instead of three copies that each read the whole path at every node. A document with a root `x-ext`, which
 * holds the external files a bundler pulled in, still goes through that package.
 * One result differs: a nullable schema whose `type` is a list gets `null` added to it, where that package nests the list.
 *
 * @example
 * ```ts
 * upgradeThreeToThreeOne({ openapi: '3.0.3', components: { schemas: { Name: { type: 'string', nullable: true } } } })
 * // { openapi: '3.1.1', components: { schemas: { Name: { type: ['string', 'null'] } } } }
 * ```
 */
export function upgradeThreeToThreeOne(document: Record<string, unknown>): Record<string, unknown> {
  if (document === null || typeof document.openapi !== 'string' || !document.openapi.startsWith('3.0')) return document
  // A shallow copy, since that package sets the new version on the document it is given.
  if (Object.hasOwn(document, 'x-ext')) return upgradeFromThreeToThreeOne({ ...document })

  return new Upgrader().upgrade(document)
}
