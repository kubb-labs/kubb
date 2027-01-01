import { isObject, namedMapKeys, readPointer, unescapePointerToken } from '@internals/utils'
import { isDataKey } from './data-keys.ts'

type Node = Record<string, unknown>

/**
 * What a node is, which decides how its keys read:
 *
 * - `object`: an OpenAPI object, such as an operation or a parameter.
 * - `map`, `contentMap`, and `schemaMap`: a map whose keys are names the author chose, of objects, media types, and schemas.
 * - `media`: an entry of a `content` map.
 * - `schema`: a schema. `body` is the `schema` of a media type, and `arm` is a member of a `oneOf` or `anyOf`.
 */
type Place = 'object' | 'map' | 'contentMap' | 'schemaMap' | 'media' | 'schema' | 'body' | 'arm'

/** How a nullable composition moved into an `anyOf`, so a `$ref` into it can follow. */
type Move = { keywords: Array<string>; unwrapped: boolean }

const placesOf = (place: Place, keys: Iterable<string>): Array<[string, Place]> => Array.from(keys, (key) => [key, place])
const schemaMaps = placesOf('schemaMap', ['properties', 'patternProperties', 'dependentSchemas', '$defs', 'definitions', 'schemas'])

// What a key of a schema holds, when it is not a plain schema.
const schemaPlaces = new Map<string, Place>([...schemaMaps, ...placesOf('arm', ['oneOf', 'anyOf'])])
// What a key of an OpenAPI object holds, when it is not a plain object. A later entry wins.
const objectPlaces = new Map<string, Place>([
  ...placesOf('map', [...namedMapKeys, 'paths', 'webhooks', 'encoding']),
  ...placesOf('schema', ['schema', 'items', 'allOf', 'anyOf', 'oneOf', 'not', 'additionalProperties']),
  ...schemaMaps,
  ['content', 'contentMap'],
])
const compositionKeys = ['allOf', 'anyOf', 'oneOf']
const annotationKeys = new Set(['title', 'description', 'deprecated', 'default', 'example', 'examples', 'externalDocs', 'readOnly', 'writeOnly'])

// The place of an entry of a map, and of an item of a list under the same key.
const entryPlaces: Partial<Record<Place, Place>> = { map: 'object', contentMap: 'media', schemaMap: 'schema' }

const isSchemaPlace = (place: Place): boolean => place === 'schema' || place === 'body' || place === 'arm'

function placeOf(key: string, parent: Place): Place {
  const entry = entryPlaces[parent]
  if (entry) return entry
  if (isSchemaPlace(parent)) return schemaPlaces.get(key) ?? 'schema'
  if (parent === 'media' && key === 'schema') return 'body'

  return objectPlaces.get(key) ?? (key.endsWith('Schema') ? 'schema' : 'object')
}

class Upgrader {
  // The refs that point into a composition, and the compositions that moved. A moved composition can break such a ref.
  readonly #compositionRefs: Array<Node> = []
  readonly #moves = new Map<unknown, Move>()
  // The parts a Scalar bundle keeps under `x-ext`, with the place of the first ref to each, which says how to read it.
  readonly #bundledParts = new Map<string, Place>()

  upgrade(document: Node): Node {
    const upgraded = this.#convert(document, 'object') as Node
    upgraded.openapi = '3.1.1'
    if (upgraded['x-webhooks'] !== undefined) {
      upgraded.webhooks = this.#convert(upgraded['x-webhooks'], 'map')
      delete upgraded['x-webhooks']
    }
    // Converting a part can add the parts it refers to, which the loop then reaches too.
    for (const [ref, place] of this.#bundledParts) this.#convertBundledPart(upgraded, ref, place)
    if (this.#moves.size) for (const node of this.#compositionRefs) node.$ref = this.#follow(String(node.$ref), upgraded)

    return upgraded
  }

  // Returns a converted copy, so an object that YAML anchors share between two places is converted for each.
  #convert(value: unknown, place: Place): unknown {
    if (Array.isArray(value)) return value.map((item) => this.#convert(item, entryPlaces[place] ?? place))
    if (!isObject(value)) return value

    const node: Node = { ...value }
    const isMap = place in entryPlaces
    for (const key of Object.keys(node)) {
      if (isMap || !isDataKey(key)) node[key] = this.#convert(node[key], placeOf(key, place))
    }
    if (isMap) return node
    this.#noteRef(node, place)

    return this.#convertKeywords(node, place)
  }

  #noteRef(node: Node, place: Place): void {
    const { $ref } = node
    if (typeof $ref !== 'string') return
    if (/\/(all|any|one)Of\//.test($ref)) this.#compositionRefs.push(node)
    if ($ref.startsWith('#/x-ext/') && !this.#bundledParts.has($ref)) this.#bundledParts.set($ref, isSchemaPlace(place) ? 'schema' : place)
  }

  // A part that names its own version, other than 3.0, is no OpenAPI 3.0.
  #convertBundledPart(document: Node, ref: string, place: Place): void {
    const resource = readPointer(document, ref.split('/').slice(0, 3).join('/'))
    if (!isObject(resource) || 'swagger' in resource || '$schema' in resource) return
    if (typeof resource.openapi === 'string' && !resource.openapi.startsWith('3.0')) return
    if (!isObject(readPointer(document, ref))) return

    const end = ref.lastIndexOf('/')
    const parent = readPointer(document, ref.slice(0, end))
    const key = unescapePointerToken(decodeURIComponent(ref.slice(end + 1)))
    if (isObject(parent)) parent[key] = this.#convert(parent[key], place)
  }

  #convertKeywords(node: Node, place: Place): Node {
    const isSchema = isSchemaPlace(place)
    if (isSchema) this.#convertNullable(node, place)
    convertBound(node, 'minimum', 'exclusiveMinimum')
    convertBound(node, 'maximum', 'exclusiveMaximum')
    if (node.example !== undefined) {
      node.examples = isSchema ? [node.example] : { default: { value: node.example } }
      delete node.example
    }

    return isSchema ? convertFormat(node, place) : node
  }

  #convertNullable(schema: Node, place: Place): void {
    const { nullable, type, $ref } = schema
    delete schema.nullable
    if (nullable !== true) return

    const keywords = compositionKeys.filter((key) => Array.isArray(schema[key]))
    if (type !== undefined) schema.type = [type, 'null']
    else if (typeof $ref === 'string') {
      const target = { $ref }
      schema.anyOf = [target, { type: 'null' }]
      delete schema.$ref
      if (this.#compositionRefs.at(-1) === schema) this.#compositionRefs[this.#compositionRefs.length - 1] = target
    } else if (keywords.length) this.#moveComposition(schema, keywords)
    // Some exporters write a member that holds only `nullable: true` for "or null".
    else if (place === 'arm' && Object.keys(schema).every((key) => annotationKeys.has(key) || key.startsWith('x-'))) schema.type = 'null'
  }

  // The keywords next to the composition stay outside the union.
  #moveComposition(schema: Node, keywords: Array<string>): void {
    const moved = Object.fromEntries(compositionKeys.filter((key) => schema[key] !== undefined).map((key) => [key, schema[key]]))
    const { allOf } = schema
    const unwrapped = Object.keys(moved).length === 1 && Array.isArray(allOf) && allOf.length === 1
    schema.anyOf = [unwrapped ? allOf[0] : moved, { type: 'null' }]
    delete schema.allOf
    delete schema.oneOf
    this.#moves.set(schema, { keywords, unwrapped })
  }

  // Points `ref` at the same schema after the compositions on its way moved.
  #follow(ref: string, document: Node): string {
    const tokens = ref.slice(2).split('/')
    let pointer = '#'
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index] ?? ''
      const move = this.#moves.get(readPointer(document, pointer))
      if (!move?.keywords.includes(token)) {
        pointer += `/${token}`
        continue
      }
      pointer += '/anyOf/0'
      if (token === 'allOf' && move.unwrapped && tokens[index + 1] === '0') index++
      else pointer += `/${token}`
    }

    return pointer
  }
}

// 3.0 marks a bound as exclusive with a boolean, and 3.1 has the bound itself in `exclusiveMinimum`.
function convertBound(node: Node, bound: string, exclusive: string): void {
  if (typeof node[exclusive] !== 'boolean') return
  if (node[exclusive] && node[bound] !== undefined) {
    node[exclusive] = node[bound]
    delete node[bound]
  } else delete node[exclusive]
}

// 3.1 describes binary data by its media type and encoding. The `content` key already names the media type of a whole body.
function convertFormat(schema: Node, place: Place): Node {
  const { type, format } = schema
  if (type !== 'string' && !(Array.isArray(type) && type.includes('string'))) return schema
  if (format === 'binary') {
    const { type: _type, format: _format, ...rest } = schema
    return place === 'body' ? rest : { contentMediaType: 'application/octet-stream', ...rest }
  }
  if (format !== 'base64' && format !== 'byte') return schema
  const { format: _format, ...rest } = schema

  return { ...rest, contentEncoding: 'base64' }
}

/**
 * Converts an OpenAPI 3.0 document to 3.1 in one walk. Examples, defaults, enum values, links, and `x-` extensions stay as written.
 */
export function upgradeOpenApi30(document: Record<string, unknown>): Record<string, unknown> {
  return new Upgrader().upgrade(document)
}
