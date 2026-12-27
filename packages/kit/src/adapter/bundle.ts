import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { escapePointerToken, memo, namedEntryKeys, redactUrl } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import type { AdapterParseOptions, AdapterSource, Diagnostic } from '@kubb/core'
import { bundle } from 'api-ref-bundler'
import { resolveSchemaIds, scanDocument } from './schemaIds.ts'
import { assertInputExists, isAccessRefused, parseYaml, readSource, resolveSource, toParseError, urlRegExp } from './source.ts'

type RefusalDiagnostic = InstanceType<typeof Diagnostics.Error>['diagnostic']

type LoadOptions = AdapterParseOptions & { sources?: Array<string> }

/**
 * Rewrites `$id` and `$anchor` refs in place, then tells whether a `$ref` still points outside the document.
 */
function resolveTargets(document: unknown): boolean {
  const scan = scanDocument(document)
  if (!scan.schemaIds) return scan.externalRef
  resolveSchemaIds(document)
  return scanDocument(document).externalRef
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
 * Bundles a multi-file spec into a single document via `api-ref-bundler`.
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
  { document, sources = [], harness, signal }: LoadOptions & { document?: object } = {},
): Promise<unknown> {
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
  const hasExternalRef = resolveTargets(root)

  if (typeof root === 'object' && root !== null && !hasExternalRef) return root
  entry = getBaseUri(pathOrUrl, root)
  entryDocument = root

  return bundle(entry, resolver, {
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
  })
}

// Inline input has no file of its own, so its relative `$ref`s resolve from a stand-in name in `root`.
const inlineInputName = '<inline input>'

async function loadInline({ data, root }: Extract<AdapterSource, { type: 'data' }>, options: LoadOptions): Promise<unknown> {
  const document =
    typeof data === 'string'
      ? parseYaml(data, {
          origin: 'the inline `input` string',
          help: 'Fix the syntax at the reported line. Kubb reads `input` as an inline spec, not a file path, because it starts with `{`, `[`, `openapi:`, or `swagger:`, or spans several lines.',
        })
      : structuredClone(data as object)
  // `bundleDocument` returns the document as is when it has no external ref.
  if (root && document && typeof document === 'object') return bundleDocument(join(root, inlineInputName), { ...options, document })
  resolveTargets(document)
  return document
}

/**
 * Loads the document of a YAML or JSON `source` and bundles the files its `$ref`s point at. Each file or URL read lands in `sources`.
 */
export async function loadDocument(source: AdapterSource, options: LoadOptions = {}): Promise<unknown> {
  if (source.type === 'data') return loadInline(source, options)
  await assertInputExists(source.path)
  return bundleDocument(source.path, options)
}

/**
 * Loads a `source` in another format: `read` turns its text into data. Inline data that is not a string is returned as is.
 */
export async function loadText(
  source: AdapterSource,
  { read, sources = [], harness, signal }: LoadOptions & { read: (text: string) => unknown },
): Promise<unknown> {
  if (source.type === 'data' && typeof source.data !== 'string') return source.data
  if (source.type === 'path') {
    await assertInputExists(source.path)
    sources.push(source.path)
  }
  const text =
    source.type === 'path' ? await readSource(source.path, { signal, fetch: harness && ((url, init) => harness.fetch(url, init)) }) : (source.data as string)
  try {
    return await read(text)
  } catch (error) {
    throw toParseError({
      message: `Cannot parse ${source.type === 'path' ? redactUrl(source.path) : 'the inline `input` string'}`,
      help: 'Fix the syntax of the spec, or set the `adapter` for its format.',
      error,
    })
  }
}
