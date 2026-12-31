import { getErrorMessage, namedMapKeys, readPointer, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import { upgradeFromTwoToThree } from '@scalar/openapi-upgrader/2.0-to-3.0'
import { isReference } from '@kubb/schema-json'
import { markLegacyDocument } from './document-version.ts'
import type { Document } from './document.ts'
import { upgradeThreeToThreeOne } from './upgrade-three-to-three-one.ts'

type NormalizerOptions = {
  document: Document
  /** The document was upgraded from Swagger 2.0 or OpenAPI 3.0. */
  legacy: boolean
}

/**
 * Replaces each `$ref` into `#/paths/...` with a copy of its target, in place.
 *
 * The Swagger 2.0 upgrade moves `responses/200/schema` under `content`, so a ref to the old location
 * would no longer resolve. A ref that points back into itself is kept, since inlining it never ends.
 */
function inlinePathRefs(node: unknown, resolve: (ref: string) => unknown, visiting: Array<string> = []): unknown {
  if (!node || typeof node !== 'object') {
    return node
  }

  const ref = (node as { $ref?: unknown }).$ref
  if (typeof ref === 'string' && ref.startsWith('#/paths/') && !visiting.includes(ref)) {
    const target = resolve(ref)
    return target && typeof target === 'object' ? inlinePathRefs(structuredClone(target), resolve, [...visiting, ref]) : node
  }

  for (const [key, value] of Object.entries(node)) {
    ;(node as Record<string, unknown>)[key] = inlinePathRefs(value, resolve, visiting)
  }
  return node
}

// Their values are data, not schemas: an `enum` or `const` can hold an object that looks like a schema.
const dataKeys = new Set(['example', 'examples', 'default', 'enum', 'const', 'links'])

const mapKeys = new Set([...namedMapKeys, 'webhooks'])

function isDataKey(key: string): boolean {
  return dataKeys.has(key) || key.startsWith('x-')
}

function hasNullType(type: unknown): boolean {
  return type === 'null' || (Array.isArray(type) && type.includes('null'))
}

function isArrayOnly(type: unknown): boolean {
  return Array.isArray(type) && type.every((member) => member === 'array' || member === 'null')
}

function allowsNull(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object' || isReference(schema)) return false
  const { nullable, type, 'x-nullable': extensionNullable } = schema as Record<string, unknown>

  return (nullable ?? extensionNullable) === true || hasNullType(type)
}

function addNullToEnum(schema: unknown): void {
  if (!schema || typeof schema !== 'object') return

  const record = schema as Record<string, unknown>
  if (Array.isArray(record.enum) && !record.enum.includes(null)) record.enum = [...record.enum, null]
}

function childNodes(node: object, inMap: boolean): Array<[unknown, boolean]> {
  if (Array.isArray(node)) return node.map((item) => [item, false])

  const record = node as Record<string, unknown>
  if (inMap) return Object.values(record).map((value) => [value, false])

  return Object.keys(record)
    .filter((key) => !isDataKey(key))
    .map((key) => [record[key], mapKeys.has(key)])
}

class Normalizer {
  readonly #document: Document
  readonly #legacy: boolean
  readonly #visited = new WeakSet<object>()

  constructor({ document, legacy }: NormalizerOptions) {
    this.#document = document
    this.#legacy = legacy
  }

  /**
   * Rewrites the schemas of the document in place to what the converters read, once per object. Examples, defaults,
   * enum values, links and `x-` extensions stay as written.
   */
  normalize(): void {
    this.#walk(this.#document, false)
  }

  // `inMap` is true while `node` is a map whose keys are names the author chose.
  #walk(node: unknown, inMap: boolean): void {
    if (!node || typeof node !== 'object' || this.#visited.has(node)) return
    this.#visited.add(node)
    if (!Array.isArray(node) && !inMap) this.#normalizeSchema(node as Record<string, unknown>)

    for (const [child, childIsMap] of childNodes(node, inMap)) this.#walk(child, childIsMap)
  }

  // The upgrade turns a boolean `exclusiveMinimum` or `exclusiveMaximum` from 3.0 into a number, so one left over comes
  // from a 3.1 document, where it means nothing. In a document upgraded from 3.0, a nullable `enum` gains `null`, so the
  // 3.1 reading of an `enum` without it does not apply. The `allOf` fragments gain it too, since they merge into one enum.
  #normalizeSchema(schema: Record<string, unknown>): void {
    if (typeof schema.exclusiveMinimum === 'boolean') delete schema.exclusiveMinimum
    if (typeof schema.exclusiveMaximum === 'boolean') delete schema.exclusiveMaximum
    if (!this.#legacy) return

    if (this.#isNullableEnum(schema)) addNullToEnum(schema)
    if (hasNullType(schema.type) && Array.isArray(schema.allOf)) {
      for (const fragment of schema.allOf) addNullToEnum(fragment)
    }
  }

  // In 3.0 `nullable` allows `null` whatever the `enum` lists, and a `oneOf` or `anyOf` with an `enum` is nullable when a
  // member is. An array-only type is left out, since the converter moves its `enum` into `items` and `null` would make
  // the items nullable.
  #isNullableEnum(schema: Record<string, unknown>): boolean {
    if (hasNullType(schema.type)) return !isArrayOnly(schema.type)
    const members = [schema.oneOf, schema.anyOf].flatMap((list) => (Array.isArray(list) ? list : []))
    if (!members.length) return false
    if (allowsNull(schema)) return true

    return members.some((member) => allowsNull(isReference(member) ? readPointer(this.#document, member.$ref) : member))
  }
}

function createNormalizer(options: NormalizerOptions): Normalizer {
  return new Normalizer(options)
}

/**
 * Upgrades Swagger 2.0 or OpenAPI 3.0 to 3.1.
 */
export function upgradeDocument(raw: Record<string, unknown>): Document {
  // Unquoted `swagger: 2.0` parses as the number 2, which `upgrade` does not recognise as a version.
  for (const key of ['swagger', 'openapi']) {
    const version = raw[key]
    if (typeof version === 'number') raw[key] = Number.isInteger(version) ? version.toFixed(1) : String(version)
  }
  if ('swagger' in raw) inlinePathRefs(raw, (ref) => readPointer(raw, ref))

  // The two steps chain Swagger 2.0 -> 3.0 -> 3.1, leaving documents already on 3.1 untouched.
  const version = raw.openapi ?? raw.swagger
  const declared = String(version)
  const legacy = /^(2|3\.0)(\.|$)/.test(declared)
  try {
    const document = upgradeThreeToThreeOne(upgradeFromTwoToThree(raw)) as Document
    createNormalizer({ document, legacy }).normalize()
    if (legacy) markLegacyDocument(document)
    return document
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidDocument,
      severity: 'error',
      message: `Cannot upgrade the document${version ? ` (version ${declared})` : ''} to OpenAPI 3.1: ${getErrorMessage(error)}`,
      help: 'Kubb reads Swagger 2.0, OpenAPI 3.0, and OpenAPI 3.1. Set `swagger` or `openapi` to one of those versions, and fix the reported problem in the document.',
      location: { kind: 'config' },
      cause: toError(error),
    })
  }
}
