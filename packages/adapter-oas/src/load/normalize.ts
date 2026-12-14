import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { escapePointerToken, getErrorMessage, memo, redactUrl, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import type { DiagnosticLocation } from '@kubb/core'
import type { AdapterSource, Diagnostic, Harness } from '@kubb/kit'
import { upgrade } from '@scalar/openapi-upgrader'
import { bundle } from 'api-ref-bundler'
import { namedEntryKeys } from '../constants.ts'
import { isReference, markLegacyDocument } from '../oas.ts'
import { createRefs, type Refs } from '../refs.ts'
import type { Document } from '../types.ts'
import type { SpecError, ValidationErrors, WorkerResult } from './validateSpec.ts'
import { type DocumentScan, resolveSchemaIds, scanDocument } from './schemaIds.ts'
import { assertInputExists, isAccessRefused, parseYaml, resolveSource, urlRegExp } from './source.ts'

type RefusalDiagnostic = InstanceType<typeof Diagnostics.Error>['diagnostic']

type NormalizeContext = {
  legacy: boolean
  getRefs: () => Refs
  visited: WeakSet<object>
}

// The scan of each document returned unbundled, so a later step can skip a walk it answers.
const scans = new WeakMap<object, DocumentScan>()

/**
 * Rewrites `$id` and `$anchor` refs in place, then returns the scan of the result.
 */
function resolveTargets(document: unknown): DocumentScan {
  const scan = scanDocument(document)
  if (!scan.schemaIds) return scan
  resolveSchemaIds(document)
  return scanDocument(document)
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

/**
 * True when `path` runs through an `x-` vendor extension. Kubb never reads an extension, so a `$ref`
 * Kubb cannot read inside one cannot change the output.
 */
function isExtensionPath(path: ReadonlyArray<string | number>): boolean {
  // An entry name in a named map is never a keyword itself, so a property named `dependentSchemas` holds keywords again.
  let inNamedMap = false
  for (const token of path) {
    const key = String(token)
    if (key.startsWith('x-') && !inNamedMap) return true
    inNamedMap = !inNamedMap && namedEntryKeys.has(key)
  }
  return false
}

/**
 * True when `node` is the value at `path` in `document`. api-ref-bundler reports the output path of a
 * failed `$ref`, so this tells a `$ref` in the input itself from one in a file it pulled in.
 */
function isNodeAt(document: unknown, path: ReadonlyArray<string | number>, node: unknown): boolean {
  let current = document
  for (const token of path) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, token)) return false
    current = (current as Record<string | number, unknown>)[token]
  }
  return current === node
}

/**
 * Returns the base for relative `$ref`s: the 3.2 `$self` resolved against `pathOrUrl`, else `pathOrUrl`.
 */
export function getBaseUri(pathOrUrl: string, root: unknown): string {
  const self = root && typeof root === 'object' ? (root as { $self?: unknown }).$self : undefined
  if (typeof self !== 'string' || !self) return pathOrUrl
  try {
    if (urlRegExp.test(self)) return new URL(self).href
    if (/^file:/i.test(self)) return fileURLToPath(self)
    if (/^[a-z][a-z\d+.-]*:/i.test(self)) return pathOrUrl
    return urlRegExp.test(pathOrUrl) ? new URL(self, pathOrUrl).href : resolve(dirname(pathOrUrl), self)
  } catch {
    return pathOrUrl
  }
}

/**
 * Bundles a multi-file OpenAPI document into a single document via `api-ref-bundler`.
 *
 * External file schemas are hoisted into named `components.schemas` entries, so a property
 * pointing at `./schemas/User.yaml` ends up referencing `#/components/schemas/User`. Generators
 * can then emit a named type with an import instead of inlining the shape. Sources are read with
 * the Bun-aware `read` util for local YAML and JSON files, and with `fetch` for HTTP(S) URLs.
 *
 * A document with no `$ref` outside itself has nothing to bundle, so it skips `api-ref-bundler`
 * and returns as parsed. `bundle` only rewrites external refs into internal ones; on an
 * all-internal document it is a no-op that still walks the whole tree to confirm that, which
 * costs real time on a large spec.
 *
 * `document` stands in for the file at `pathOrUrl`, such as inline input. Relative `$ref`s resolve
 * against the OpenAPI 3.2 `$self` when the document sets one. Every other file or URL read,
 * including one that fails, lands in `sources`. A `$ref` that cannot be read reports
 * `KUBB_REF_NOT_FOUND` at the key that holds it, as a warning when it sits inside an `x-` extension.
 * So does any local file from a URL input. With `harness`, every `$ref` file and every URL is read
 * through it, and a target its rules refuse reports `KUBB_ACCESS_REFUSED`. Without one, a `$ref` reads
 * any file and host. `signal` cancels every request.
 *
 * @example Local file
 * `const document = await bundleDocument('./openapi.yaml')`
 *
 * @example Remote URL
 * `const document = await bundleDocument('https://example.com/openapi.yaml')`
 */
export async function bundleDocument(
  pathOrUrl: string,
  {
    document,
    sources = [],
    harness,
    signal,
  }: {
    document?: Document
    sources?: Array<string>
    harness?: Harness
    signal?: AbortSignal
  } = {},
): Promise<Document> {
  const cache = memo.create<string, Promise<object | string>>()
  // api-ref-bundler refers to the same URL as both `https://` and the posix-normalized
  // `https:/`, and to `./openapi.yaml` as `openapi.yaml`, so key on the canonical href or the
  // normalized path to fetch each source once and to match the input.
  const toKey = (sourcePath: string) => (urlRegExp.test(sourcePath) ? new URL(sourcePath).href : normalize(sourcePath))
  const refused = new Set<string>()
  // What the harness refused, by the key of the file or URL it refused.
  const harnessRefusals = new Map<string, RefusalDiagnostic>()
  const read = ({ sourcePath, isRef }: { sourcePath: string; isRef: boolean }) => {
    if (!harness) return resolveSource(sourcePath, { remember: !isRef, signal })
    return resolveSource(sourcePath, {
      remember: !isRef,
      signal,
      fetch: (url, init) => harness.fetch(url, init),
      // The input itself is the file the host named, so only what it refers to goes through the rules.
      read: isRef ? (file) => harness.read(file) : undefined,
    }).catch((error: unknown) => {
      if (isRef && isAccessRefused(error)) harnessRefusals.set(toKey(sourcePath), error.diagnostic)
      throw error
    })
  }
  const refDiagnostic = ({ message, target }: { message: string; target: string | undefined }): RefusalDiagnostic => {
    const harnessRefusal = target === undefined ? undefined : harnessRefusals.get(target)
    if (harnessRefusal) return harnessRefusal
    if (target === undefined || !refused.has(target)) {
      return {
        code: Diagnostics.code.refNotFound,
        severity: 'error',
        message: `Could not bundle an external \`$ref\`. ${message.replace(/https?:\/\/[^\s"'`<>]+/gi, (match) => redactUrl(match))}.`,
        help: 'Check that the file or URL the `$ref` points at exists and is readable, or fix the `$ref`.',
      }
    }
    return {
      code: Diagnostics.code.accessRefused,
      severity: 'error',
      message: `Refused an external \`$ref\` to the local file ${target}.`,
      help: 'This input reads no local file. Inline the schema, or serve the file from a URL.',
    }
  }

  let entry = pathOrUrl
  let entryDocument: object | string | undefined = document
  const resolver = async (sourcePath: string) => {
    if (entryDocument !== undefined && toKey(sourcePath) === toKey(entry)) {
      return entryDocument
    }
    const key = toKey(sourcePath)
    const isRef = key !== toKey(pathOrUrl)
    // A URL input has no folder of its own, so it reads no local file.
    if (isRef && !urlRegExp.test(sourcePath) && urlRegExp.test(pathOrUrl)) {
      refused.add(key)
      throw new Error(`Refused ${redactUrl(sourcePath)}`)
    }
    return memo(cache, key, () => {
      sources.push(key)
      return read({ sourcePath, isRef })
    })
  }

  // api-ref-bundler swallows resolver errors and leaves refs unresolved, so surface an
  // unreadable input document as a hard error before bundling.
  const root = await resolver(pathOrUrl)
  // Before bundling, so a `$ref` to a schema's `$id` URL is not fetched.
  const scan = resolveTargets(root)

  if (typeof root === 'object' && root !== null && !scan.externalRef) {
    scans.set(root, scan)
    return root as Document
  }
  entry = getBaseUri(pathOrUrl, root)
  entryDocument = root

  return (await bundle(entry, resolver, {
    hooks: {
      onError: (message, { path, value }, detail) => {
        // api-ref-bundler also swallows a canceled request, so stop here instead of reporting it as a missing ref.
        signal?.throwIfAborted()
        // Only a `$ref` in the input itself has a key in the document to point at.
        const pointer = isNodeAt(root, path, value) ? `#/${path.map((token) => escapePointerToken(String(token))).join('/')}` : undefined
        const diagnostic: Diagnostic = {
          // api-ref-bundler drops the rejection's message, so a failed `$ref` is matched by the key of its target.
          ...refDiagnostic({ message, target: detail && toKey(detail.document) }),
          severity: isExtensionPath(path) ? 'warning' : 'error',
          ...(pointer && { location: { kind: 'schema', pointer } }),
        }
        if (!Diagnostics.report(diagnostic) && diagnostic.severity === 'error') {
          throw new Diagnostics.Error(diagnostic)
        }
      },
    },
  })) as Document
}

function readInlineData(data: unknown): Document {
  if (typeof data !== 'string') return structuredClone(data as Document)
  return parseYaml(data, {
    origin: 'the inline `input` string',
    help: 'Fix the syntax at the reported line. Kubb reads `input` as an inline spec, not a file path, because it starts with `{`, `[`, `openapi:`, or `swagger:`, or spans several lines.',
  }) as Document
}

// Inline input has no file of its own, so its relative `$ref`s resolve from a stand-in name in `root`.
const inlineInputName = '<inline input>'

/**
 * Creates a `Document` from an `AdapterSource`.
 *
 * - `{ type: 'path' }` bundles an absolute file path (core resolves `input`) or remote URL via
 *   `api-ref-bundler`, hoisting external file schemas into named `components.schemas` entries so
 *   generators can emit named types and imports.
 * - `{ type: 'data' }` parses an inline string (YAML/JSON) or raw object, then bundles its
 *   external `$ref`s from `root` when it has any. Each file or URL read lands in `sources`.
 *
 * Swagger 2.0 and OpenAPI 3.0 documents are up-converted to OpenAPI 3.1 via `@scalar/openapi-upgrader`.
 *
 * @example
 * ```ts
 * const document = await parseFromConfig({ type: 'path', path: './openapi.yaml' })
 * const document = await parseFromConfig({ type: 'data', data: '{"openapi":"3.0.0",...}' })
 * ```
 */
export async function parseFromConfig(
  source: AdapterSource,
  sources: Array<string> = [],
  { harness, signal }: { harness?: Harness; signal?: AbortSignal } = {},
): Promise<Document> {
  const raw = await (async (): Promise<Document> => {
    // YAML parsing also handles JSON.
    if (source.type === 'data') {
      const data = readInlineData(source.data)
      const isObject = Boolean(data) && typeof data === 'object'
      // `bundleDocument` returns the document as is when it has no external ref.
      if (source.root && isObject) return bundleDocument(join(source.root, inlineInputName), { document: data, sources, harness, signal })
      const scan = resolveTargets(data)
      if (isObject) scans.set(data, scan)
      return data
    }
    await assertInputExists(source.path)
    return bundleDocument(source.path, { sources, harness, signal })
  })()

  return upgradeDocument(raw, { pathRefs: scans.get(raw)?.pathRefs ?? true })
}

// Their values are data, not schemas: an `enum` or `const` can hold an object that looks like a schema.
const dataKeys = new Set(['example', 'examples', 'default', 'enum', 'const', 'links'])

const mapKeys = new Set([...namedEntryKeys, 'webhooks'])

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

/**
 * Whether a schema upgraded from 3.0 allows `null` next to an `enum` that leaves it out. In 3.0 `nullable`
 * allows `null` whatever the `enum` lists, and a `oneOf` or `anyOf` with an `enum` is nullable when a member is.
 * An array-only type is left out, since the converter moves its `enum` into `items` and `null` would make the items nullable.
 */
function isNullableEnum(schema: Record<string, unknown>, { getRefs }: NormalizeContext): boolean {
  if (hasNullType(schema.type)) return !isArrayOnly(schema.type)
  const members = [schema.oneOf, schema.anyOf].flatMap((list) => (Array.isArray(list) ? list : []))
  if (!members.length) return false
  if (allowsNull(schema)) return true

  return members.some((member) => allowsNull(isReference(member) ? getRefs().resolve(member.$ref, { report: false }) : member))
}

/**
 * Rewrites one schema to what the converters read.
 *
 * A boolean `exclusiveMinimum` or `exclusiveMaximum` is dropped: the upgrade turns the 3.0 form into a
 * number, so a boolean left over comes from a 3.1 document, where it means nothing.
 *
 * In a document upgraded from 3.0, a nullable `enum` gains `null`, so the 3.1 reading of an `enum` without it
 * does not apply. The `allOf` fragments of a nullable schema gain it too, since they merge into one enum.
 */
function normalizeSchema(schema: Record<string, unknown>, context: NormalizeContext): void {
  if (typeof schema.exclusiveMinimum === 'boolean') delete schema.exclusiveMinimum
  if (typeof schema.exclusiveMaximum === 'boolean') delete schema.exclusiveMaximum
  if (!context.legacy) return

  if (isNullableEnum(schema, context)) addNullToEnum(schema)
  if (hasNullType(schema.type) && Array.isArray(schema.allOf)) {
    for (const fragment of schema.allOf) addNullToEnum(fragment)
  }
}

function addNullToEnum(schema: unknown): void {
  if (!schema || typeof schema !== 'object') return

  const record = schema as Record<string, unknown>
  if (Array.isArray(record.enum) && !record.enum.includes(null)) record.enum = [...record.enum, null]
}

/**
 * Walks the schemas of `node` in place, once per object, leaving examples, defaults, enum values, links and `x-`
 * extensions alone. `inMap` is true while `node` is a map whose keys are names the author chose.
 */
function normalizeKeywords(node: unknown, context: NormalizeContext, inMap = false): void {
  if (!node || typeof node !== 'object' || context.visited.has(node)) return
  context.visited.add(node)
  if (!Array.isArray(node) && !inMap) normalizeSchema(node as Record<string, unknown>, context)

  for (const [child, childIsMap] of childNodes(node, inMap)) normalizeKeywords(child, context, childIsMap)
}

function childNodes(node: object, inMap: boolean): Array<[unknown, boolean]> {
  if (Array.isArray(node)) return node.map((item) => [item, false])

  const record = node as Record<string, unknown>
  if (inMap) return Object.values(record).map((value) => [value, false])

  return Object.keys(record)
    .filter((key) => !isDataKey(key))
    .map((key) => [record[key], mapKeys.has(key)])
}

/** Upgrades Swagger 2.0 or OpenAPI 3.0 to 3.1. `pathRefs: false` skips the `#/paths/` ref walk. */
function upgradeDocument(raw: Document, { pathRefs = true }: { pathRefs?: boolean } = {}): Document {
  // Unquoted `swagger: 2.0` parses as the number 2, which `upgrade` does not recognise as a version.
  if (raw && typeof raw === 'object') {
    const document = raw as Record<string, unknown>
    for (const key of ['swagger', 'openapi']) {
      const version = document[key]
      if (typeof version === 'number') {
        document[key] = Number.isInteger(version) ? version.toFixed(1) : String(version)
      }
    }
  }

  if (raw && typeof raw === 'object' && 'swagger' in raw && pathRefs) {
    const refs = createRefs(raw)
    inlinePathRefs(raw, (ref) => refs.resolve(ref, { report: false }))
  }

  // `upgrade` chains Swagger 2.0 -> 3.0 -> 3.1, leaving documents already on 3.1 untouched.
  const declared = raw && typeof raw === 'object' ? ((raw as { openapi?: unknown }).openapi ?? (raw as { swagger?: unknown }).swagger) : undefined
  const legacy = declared !== undefined && /^(2|3\.0)(\.|$)/.test(String(declared))
  try {
    const document = upgrade(raw, '3.1') as Document
    let refs: Refs | undefined
    normalizeKeywords(document, { legacy, getRefs: () => (refs ??= createRefs(document)), visited: new WeakSet() })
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

/**
 * Asserts the parsed input is an OpenAPI or Swagger document.
 *
 * {@link validateDocument} keeps spec violations non-fatal so imperfect but usable documents still
 * generate. That leniency also swallowed input that is not a document at all, which then produced
 * an empty build with a success exit code. A missing version field is the one failure that cannot
 * be a usable document, so it is fatal regardless of the `validate` option.
 */
export function assertDocument(document: Document): void {
  // An inline string with no YAML mapping parses to a plain string, which the `in` checks would throw on.
  if (document && typeof document === 'object' && ('openapi' in document || 'swagger' in document)) return

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidDocument,
    severity: 'error',
    message: 'The resolved `input` is not an OpenAPI or Swagger document: it declares no `openapi` or `swagger` version.',
    help: 'Point `input` at a document that declares `openapi` or `swagger`. If you pass an object, pass the spec itself rather than a wrapper such as `{ path }` or `{ data }`.',
    location: { kind: 'config' },
  })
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
