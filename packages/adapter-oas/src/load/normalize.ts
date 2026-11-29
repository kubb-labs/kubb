import { realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublicFetch, escapePointerToken, getErrorMessage, isNotPublicAddressError, isPathInside, memo, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import type { AdapterSource, Diagnostic, Harness } from '@kubb/kit'
import type { APIDocument } from '@readme/openapi-parser'
import { upgrade } from '@scalar/openapi-upgrader'
import { bundle } from 'api-ref-bundler'
import { isOpenApi32, markLegacyDocument } from '../oas.ts'
import { createRefs } from '../refs.ts'
import type { Document } from '../types.ts'
import type { ValidationErrors, WorkerResult } from './validateSpec.ts'
import { type DocumentScan, resolveSchemaIds, scanDocument } from './schemaIds.ts'
import { assertInputExists, isRefRefused, parseYaml, resolveSource, urlRegExp } from './source.ts'

type RefusalDiagnostic = InstanceType<typeof Diagnostics.Error>['diagnostic']

type ResolveTarget = { sourcePath: string; key: string; isRef: boolean; isUrl: boolean }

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

// Keys that hold user-named entries. An `x-` name here is a real schema, header or parameter, not an extension.
const namedEntryKeys = new Set([
  'properties',
  'patternProperties',
  'headers',
  'schemas',
  'responses',
  'parameters',
  'requestBodies',
  'examples',
  'links',
  'callbacks',
  'securitySchemes',
  'securityDefinitions',
  'pathItems',
  'definitions',
  '$defs',
])

/**
 * True when `path` runs through an `x-` vendor extension. Kubb never reads an extension, so a `$ref`
 * Kubb cannot read inside one cannot change the output.
 */
function isExtensionPath(path: ReadonlyArray<string | number>): boolean {
  return path.some((token, index) => String(token).startsWith('x-') && !namedEntryKeys.has(String(path[index - 1])))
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
 * Whether `filePath` is inside one of `folders`. Links are followed first, so a link inside a
 * folder cannot point outside it.
 */
async function isInsideFolders(filePath: string, folders: Array<string>): Promise<boolean> {
  const real = (item: string) => realpath(resolve(item)).catch(() => resolve(item))
  const target = await real(filePath)
  const realFolders = await Promise.all(folders.map(real))
  return [...folders, ...realFolders].some((folder) => isPathInside(target, folder))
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
 * So does any local file from a URL input, and a local file outside every `fileRefs` folder.
 * Every URL is read with `fetch`, the global `fetch` when unset. With `fileRefs` set and no
 * `fetch`, a `$ref` URL goes through a public-only fetch, which refuses a host,
 * or a redirect to a host, that is not public. A document sent to a sandboxed host then cannot
 * make it request internal addresses. `signal` cancels every request.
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
    fileRefs,
    signal,
    fetch,
  }: {
    document?: Document
    sources?: Array<string>
    harness?: Harness
    fileRefs?: Array<string>
    signal?: AbortSignal
    fetch?: typeof globalThis.fetch
  } = {},
): Promise<Document> {
  const cache = memo.create<string, Promise<object | string>>()
  // api-ref-bundler refers to the same URL as both `https://` and the posix-normalized
  // `https:/`, so key on the canonical href to fetch each source once and to match the input.
  const toKey = (sourcePath: string) => (urlRegExp.test(sourcePath) ? new URL(sourcePath).href : sourcePath)
  // The folders a `$ref` may read local files from. The host names them, never the document's own
  // `$self`, so a `$ref` cannot read a stored token elsewhere. A URL input has none.
  const folders = urlRegExp.test(pathOrUrl) ? [] : fileRefs
  // A host that limits local files also runs documents it does not trust, so their URLs stay public.
  const refFetch = fetch ?? (fileRefs !== undefined ? createPublicFetch() : undefined)
  const refused = new Set<string>()
  // What the harness refused, by the path api-ref-bundler names in its error.
  const harnessRefusals = new Map<string, RefusalDiagnostic>()
  const readThroughHarness = ({ sourcePath, isRef, harness }: { sourcePath: string; isRef: boolean; harness: Harness }) =>
    resolveSource(sourcePath, {
      remember: !isRef,
      signal,
      fetch: (url, init) => harness.fetch(url, init),
      // The input itself is the file the host named, so only what it refers to goes through the rules.
      read: isRef ? (file) => harness.read(file) : undefined,
    }).catch((error: unknown) => {
      if (isRef && isRefRefused(error)) harnessRefusals.set(sourcePath, error.diagnostic)
      throw error
    })
  const refusedHelp = (refusedPath: string): string => {
    if (urlRegExp.test(refusedPath)) {
      return 'This run only fetches `$ref` URLs on public hosts. Inline the schema, or serve it from a public URL. On your own agent, `--allow-file-refs` lifts the limit.'
    }
    if (folders?.length) {
      return 'This run only reads local files inside the folders its host allows, such as the project. Move the file there or inline the schema. On your own agent, `--allow-file-refs` lifts the limit.'
    }
    return 'This input reads no local file. Inline the schema, or serve the file from a URL.'
  }

  // api-ref-bundler drops the rejection's message, so `onError` looks the path up in `refused`.
  const refuse = (sourcePath: string): never => {
    refused.add(sourcePath)
    throw new Error(`Refused ${sourcePath}`)
  }
  const viaHarness = async ({ sourcePath, key, isRef, isUrl, harness }: ResolveTarget & { harness: Harness }) => {
    // A URL input has no folder of its own, so it reads no local file.
    if (isRef && !isUrl && urlRegExp.test(pathOrUrl)) refuse(sourcePath)
    return memo(cache, key, () => {
      sources.push(key)
      return readThroughHarness({ sourcePath, isRef, harness })
    })
  }
  const viaFolders = async ({ sourcePath, key, isRef, isUrl }: ResolveTarget) => {
    if (isRef && !isUrl && folders !== undefined && !(await isInsideFolders(sourcePath, folders))) refuse(sourcePath)
    return memo(cache, key, () => {
      sources.push(key)
      return resolveSource(sourcePath, { remember: !isRef, signal, fetch: isRef ? refFetch : fetch })
    }).catch((error: unknown) => (isRef && isUrl && isNotPublicAddressError(error) ? refuse(sourcePath) : Promise.reject(error)))
  }
  const refDiagnostic = (message: string): RefusalDiagnostic => {
    const harnessRefusal = [...harnessRefusals].find(([sourcePath]) => message.includes(sourcePath))?.[1]
    if (harnessRefusal) return harnessRefusal
    const refusedPath = [...refused].find((sourcePath) => message.includes(sourcePath))
    if (!refusedPath) {
      return {
        code: Diagnostics.code.refNotFound,
        severity: 'error',
        message: `Could not bundle an external \`$ref\`. ${message}.`,
        help: 'Check that the file or URL the `$ref` points at exists and is readable, or fix the `$ref`.',
      }
    }
    return {
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Refused an external \`$ref\` to ${urlRegExp.test(refusedPath) ? 'a host that is not public' : 'the local file'} ${refusedPath}.`,
      help: refusedHelp(refusedPath),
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
    const isUrl = urlRegExp.test(sourcePath)
    return harness ? viaHarness({ sourcePath, key, isRef, isUrl, harness }) : viaFolders({ sourcePath, key, isRef, isUrl })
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
      onError: (message, { path, state }) => {
        // api-ref-bundler also swallows a canceled request, so stop here instead of reporting it as a missing ref.
        signal?.throwIfAborted()
        // Only a `$ref` in the input itself has a key in the document to point at.
        const pointer = toKey(state.baseFile) === toKey(entry) ? `#/${path.map((token) => escapePointerToken(String(token))).join('/')}` : undefined
        const diagnostic: Diagnostic = {
          ...refDiagnostic(message),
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
  { harness, fileRefs, signal, fetch }: { harness?: Harness; fileRefs?: Array<string>; signal?: AbortSignal; fetch?: typeof globalThis.fetch } = {},
): Promise<Document> {
  const raw = await (async (): Promise<Document> => {
    // YAML parsing also handles JSON.
    if (source.type === 'data') {
      const data =
        typeof source.data === 'string'
          ? (parseYaml(source.data, {
              origin: 'the inline `input` string',
              help: 'Fix the syntax at the reported line. Kubb reads `input` as an inline spec, not a file path, because it starts with `{`, `[`, `openapi:`, or `swagger:`, or spans several lines.',
            }) as Document)
          : structuredClone(source.data as Document)
      const isObject = Boolean(data) && typeof data === 'object'
      // `bundleDocument` returns the document as is when it has no external ref.
      if (source.root && isObject) return bundleDocument(join(source.root, inlineInputName), { document: data, sources, harness, fileRefs, signal, fetch })
      const scan = resolveTargets(data)
      if (isObject) scans.set(data, scan)
      return data
    }
    await assertInputExists(source.path)
    return bundleDocument(source.path, { sources, harness, fileRefs, signal, fetch })
  })()

  return upgradeDocument(raw, { pathRefs: scans.get(raw)?.pathRefs ?? true })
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

/** Reports a validation problem as a `KUBB_INVALID_SPEC` warning, a no-op outside a build. */
function reportInvalidSpec(message: string): void {
  Diagnostics.report({
    code: Diagnostics.code.invalidSpec,
    severity: 'warning',
    message,
    help: 'Fix the spec, or run `kubb validate` to list every error. Set `validate: false` on the adapter to skip this check.',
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
  // `@readme/openapi-parser` 10 throws on a 3.2 document, so say that the document was not checked instead of failing it.
  if (isOpenApi32(document)) {
    const diagnostic: Diagnostic = {
      code: Diagnostics.code.invalidSpec,
      severity: 'warning',
      message: 'The document was not validated: `@readme/openapi-parser` does not support OpenAPI 3.2 yet.',
      help: 'Set `validate: false` on the adapter to skip this check until the validator supports OpenAPI 3.2.',
    }
    if (throwOnError) throw new Diagnostics.Error(diagnostic)
    Diagnostics.report(diagnostic)
    return
  }

  // The heaviest dependency in the package, and every config importing `@kubb/adapter-oas` would
  // pay for it even with `validate` off.
  if (!throwOnError) {
    const { validateSpec } = await import('./validateSpec.ts')
    // `validateSpec` dereferences its input in place, so clone to keep the cached document intact.
    return reportResult(await validateSpec(structuredClone(document)))
  }
  const { compileErrors, validate } = await import('@readme/openapi-parser')
  const result = await validate(structuredClone(document) as APIDocument, { validate: { errors: { colorize: true } } })
  if (result.valid) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidSpec,
    severity: 'error',
    message: compileErrors(result),
    help: 'Fix each problem listed in the spec, then validate again.',
  })
}

function reportResult(result: WorkerResult): void {
  if ('thrown' in result) return reportInvalidSpec(result.thrown)
  if (!result.valid) reportValidationErrors(result)
}

function reportValidationErrors({ errors, additionalErrors }: ValidationErrors): void {
  for (const { message } of errors) {
    // The code frame after the first line numbers a JSON copy of the spec, not the user's file.
    reportInvalidSpec(message.replace(/\n.*/s, ''))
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
  // The worker would only throw on a 3.2 document, so report the warning from here.
  if (isOpenApi32(document)) return validateDocument(document)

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
