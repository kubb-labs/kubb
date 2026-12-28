import { getErrorMessage, namedMapKeys, readPointer, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import type { DiagnosticLocation } from '@kubb/core'
import { upgrade } from '@scalar/openapi-upgrader'
import { isReference } from '@kubb/schema-json'
import { markLegacyDocument } from '../oas.ts'
import type { Document } from '../types.ts'
import type { SpecError, ValidationErrors, WorkerResult } from './validateSpec.ts'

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

  // `upgrade` chains Swagger 2.0 -> 3.0 -> 3.1, leaving documents already on 3.1 untouched.
  const declared = raw.openapi ?? raw.swagger
  const legacy = /^(2|3\.0)(\.|$)/.test(String(declared))
  try {
    const document = upgrade(raw, '3.1') as Document
    createNormalizer({ document, legacy }).normalize()
    if (legacy) markLegacyDocument(document)
    return document
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidDocument,
      severity: 'error',
      message: `Cannot upgrade the document${declared ? ` (version ${String(declared)})` : ''} to OpenAPI 3.1: ${getErrorMessage(error)}`,
      help: 'Kubb reads Swagger 2.0, OpenAPI 3.0, and OpenAPI 3.1. Set `swagger` or `openapi` to one of those versions, and fix the reported problem in the document.',
      location: { kind: 'config' },
      cause: toError(error),
    })
  }
}

/** Where a validation problem sits in the spec, so the summary can print its line. */
function locationOf({ pointer, ref }: SpecError): DiagnosticLocation | undefined {
  if (!pointer) return undefined
  return ref ? { kind: 'schema', pointer, ref } : { kind: 'document', pointer }
}

/** Reports a validation problem as a `KUBB_INVALID_SPEC` warning, a no-op outside a build. */
function reportInvalidSpec(message: string, location?: DiagnosticLocation): void {
  Diagnostics.report({
    code: Diagnostics.code.invalidSpec,
    severity: 'warning',
    message,
    help: 'Fix the spec, or run `kubb validate` to list every error. Set `validate: false` on the adapter to skip this check.',
    location,
  })
}

/**
 * Validates an OpenAPI document using `@readme/openapi-parser`. Throws with `throwOnError`, otherwise warns.
 *
 * @example
 * ```ts
 * await validateDocument(document)
 * ```
 */
export async function validateDocument(document: Document, { throwOnError = false }: { throwOnError?: boolean } = {}): Promise<void> {
  // The heaviest dependency in the package, and every config importing `@kubb/adapter-oas` would
  // pay for it even with `validate` off.
  const { validateSpec } = await import('./validateSpec.ts')
  // `validateSpec` dereferences its input in place, so clone to keep the cached document intact.
  const result = await validateSpec(structuredClone(document))
  if (throwOnError) return throwResult(result)
  reportResult(result)
}

function throwResult(result: WorkerResult): void {
  if ('valid' in result && result.valid) return
  // The message lists every problem; the location is the first one the summary can place in the spec.
  const located = 'errors' in result ? result.errors.find((error) => error.pointer) : undefined
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidSpec,
    severity: 'error',
    message: 'thrown' in result ? result.thrown : result.message,
    help: 'Fix each problem listed in the spec, then validate again.',
    location: located ? locationOf(located) : undefined,
  })
}

function reportResult(result: WorkerResult): void {
  if ('thrown' in result) return reportInvalidSpec(result.thrown)
  if (!result.valid) reportValidationErrors(result)
}

function reportValidationErrors({ errors, additionalErrors }: ValidationErrors): void {
  for (const error of errors) {
    reportInvalidSpec(error.message.replace(/\n.*/s, ''), locationOf(error))
  }
  if (additionalErrors > 0) {
    reportInvalidSpec(`${additionalErrors} more validation errors are not listed.`)
  }
}

// A worker gets its own heap, whose young generation V8 lets grow to tens of megabytes before it
// collects. Validation makes mostly short-lived objects, so a small one frees them sooner at no cost in time.
const VALIDATION_WORKER_LIMITS = { maxYoungGenerationSizeMb: 4 }

/**
 * Validates like {@link validateDocument} without `throwOnError`, but in a worker thread, so the
 * build keeps generating while `@readme/openapi-parser` dereferences and checks the spec. Await the
 * returned promise inside the build's diagnostics scope to report its warnings there. Falls back to
 * validating in place where worker threads are missing, as in edge runtimes.
 */
export async function validateDocumentInWorker(document: Document): Promise<void> {
  let message: WorkerResult
  try {
    const { Worker } = await import('node:worker_threads')
    // Tests run the `.ts` source; the build emits `validateWorker.js` next to the bundle.
    const workerFile = import.meta.url.endsWith('.ts') ? './validateWorker.ts' : './validateWorker.js'
    // `workerData` is a structured clone, so the worker can dereference it without touching the cached document.
    const worker = new Worker(new URL(workerFile, import.meta.url), { workerData: document, resourceLimits: VALIDATION_WORKER_LIMITS })
    message = await new Promise<WorkerResult>((resolve, reject) => {
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', (code) => reject(new Error(`Validation worker exited with code ${code}`)))
    }).finally(() => worker.terminate())
  } catch {
    return validateDocument(document)
  }

  reportResult(message)
}
