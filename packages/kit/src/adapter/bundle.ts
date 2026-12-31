import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { escapePointerToken, isObject, isPathInside, memo, namedMapKeys, redactUrl, redactUrls } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import type { AdapterParseOptions, AdapterSource, Diagnostic } from '@kubb/core'
import { bundle } from 'api-ref-bundler'
import { resolveSchemaIds, scanDocument } from './schema-ids.ts'
import { assertInputExists, loadSource, parseYaml, readSource, toParseError, urlRegExp } from './source.ts'

type Refusal = InstanceType<typeof Diagnostics.Error>['diagnostic']

type LoadOptions = AdapterParseOptions & { sources?: Array<string> | undefined }

type BundlerOptions = LoadOptions & { path: string; root?: string | undefined; document?: object | undefined }

type FailedRef = { message: string; path: ReadonlyArray<string | number>; value: unknown; target: string | undefined }

/**
 * Rewrites `$id` and `$anchor` refs in place, then tells whether a `$ref` still points outside the document.
 */
function prepareRefs(document: unknown): boolean {
  const scan = scanDocument(document)
  if (!scan.hasSchemaIds) return scan.hasExternalRef
  resolveSchemaIds(document)
  return scanDocument(document).hasExternalRef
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
    inNamedMap = !inNamedMap && namedMapKeys.has(key)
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
    if (!isObject(current) || !Object.hasOwn(current, token)) return false
    current = current[token]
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

// api-ref-bundler refers to the same URL as both `https://` and the posix-normalized `https:/`, and to `./openapi.yaml`
// as `openapi.yaml`, so the canonical href or the normalized path names a source.
function toKey(sourcePath: string): string {
  return urlRegExp.test(sourcePath) ? new URL(sourcePath).href : normalize(sourcePath)
}

class Bundler {
  readonly #path: string
  readonly #sources: Array<string>
  readonly #root: string | undefined
  readonly #signal: LoadOptions['signal']
  readonly #cache = memo.create<string, Promise<unknown>>()
  // Why a file or URL was refused, by its key.
  readonly #refusals = new Map<string, Refusal>()
  // The input itself and its base for relative `$ref`s, since a `$ref` can point back at it.
  #baseUri: string
  #document: unknown

  constructor({ path, root, document, sources = [], signal }: BundlerOptions) {
    this.#path = path
    this.#baseUri = path
    this.#document = document
    this.#sources = sources
    this.#root = root
    this.#signal = signal
  }

  async bundle(): Promise<unknown> {
    // api-ref-bundler swallows resolver errors and leaves refs unresolved, so surface an
    // unreadable input document as a hard error before bundling.
    const root = await this.#load(this.#path)
    // Before bundling, so a `$ref` to a schema's `$id` URL is not fetched.
    const hasExternalRef = prepareRefs(root)
    if (typeof root === 'object' && root !== null && !hasExternalRef) return root

    this.#baseUri = getBaseUri(this.#path, root)
    this.#document = root

    // A file can hold a scalar or nothing. api-ref-bundler reports a document that is not an object as a failed `$ref`.
    return bundle(this.#baseUri, (sourcePath) => this.#load(sourcePath), {
      hooks: {
        // api-ref-bundler drops the rejection's message, so a failed `$ref` is matched by the key of its target.
        onError: (message, { path, value }, detail) => this.#report({ message, path, value, target: detail && toKey(detail.document) }),
      },
    })
  }

  async #load(sourcePath: string): Promise<unknown> {
    const key = toKey(sourcePath)
    if (this.#document !== undefined && key === toKey(this.#baseUri)) return this.#document

    const isRef = key !== toKey(this.#path)
    const help = isRef && !urlRegExp.test(sourcePath) ? this.#localFileHelp(sourcePath) : undefined
    if (help) {
      this.#refusals.set(key, {
        code: Diagnostics.code.accessRefused,
        severity: 'error',
        message: `Refused an external \`$ref\` to the local file ${key}.`,
        help,
      })
      throw new Error(`Refused ${redactUrl(sourcePath)}`)
    }

    return memo(this.#cache, key, () => {
      this.#sources.push(key)
      return loadSource(sourcePath, { remember: !isRef, signal: this.#signal })
    })
  }

  // What to do instead when the input may not read the local `file`: it came from a URL, or from a git repository
  // that does not hold the file. `undefined` when it may.
  #localFileHelp(file: string): string | undefined {
    if (urlRegExp.test(this.#path)) return 'This input reads no local file. Inline the schema, or serve the file from a URL.'
    if (this.#root === undefined || isPathInside(resolve(file), this.#root)) return undefined

    return 'A git `input` reads only the files of its own repository. Add the file there, inline the schema, or serve it from a URL.'
  }

  #report({ message, path, value, target }: FailedRef): void {
    // api-ref-bundler also swallows a canceled request, so stop here instead of reporting it as a missing ref.
    this.#signal?.throwIfAborted()

    const refusal = target === undefined ? undefined : this.#refusals.get(target)
    // Only a `$ref` in the input itself has a key in the document to point at.
    const pointer = isNodeAt(this.#document, path, value) ? `#/${path.map((token) => escapePointerToken(String(token))).join('/')}` : undefined
    const diagnostic: Diagnostic = {
      ...(refusal ?? {
        code: Diagnostics.code.refNotFound,
        message: `Could not bundle an external \`$ref\`. ${redactUrls(message)}.`,
        help: 'Check that the file or URL the `$ref` points at exists and is readable, or fix the `$ref`.',
      }),
      severity: isExtensionPath(path) ? 'warning' : 'error',
      ...(pointer && { location: { kind: 'schema', pointer } }),
    }
    if (!Diagnostics.report(diagnostic) && diagnostic.severity === 'error') throw new Diagnostics.Error(diagnostic)
  }
}

/**
 * Bundles a spec and the files its `$ref`s point at into one document, with `api-ref-bundler`.
 *
 * An external schema moves into `components.schemas`, so a property that points at `./schemas/User.yaml` ends up
 * at `#/components/schemas/User` and keeps its name. A document without external refs is returned as parsed,
 * since bundling it would only cost time.
 *
 * `document` stands in for the file at `path`, such as inline input. Relative `$ref`s resolve against the OpenAPI
 * 3.2 `$self` when the document sets one. Every other file or URL read, including one that fails, lands in `sources`.
 *
 * A `$ref` that cannot be read reports `KUBB_REF_NOT_FOUND` at the key that holds it, as a warning inside an `x-`
 * extension. A local file reports `KUBB_ACCESS_REFUSED` when the input is a URL, or when the file is outside `root`.
 * `signal` cancels every request.
 *
 * @example
 * `const document = await createBundler({ path: './openapi.yaml' }).bundle()`
 */
export function createBundler(options: BundlerOptions): Bundler {
  return new Bundler(options)
}

// Inline input has no file of its own, so its relative `$ref`s resolve from a stand-in name in `root`.
const inlineInputName = '<inline input>'

async function loadInline({ data, root }: Extract<AdapterSource, { type: 'data' }>, options: LoadOptions): Promise<unknown> {
  const document =
    typeof data === 'string'
      ? parseYaml(data, {
          origin: 'the inline `input` string',
          help: 'Fix the syntax at the reported line. Kubb reads `input` as an inline spec, not a file path, because it starts with `{`, `[`, or a YAML key such as `openapi: `, or spans several lines.',
        })
      : structuredClone(data)
  // The bundler returns the document as is when it has no external ref.
  if (root && document && typeof document === 'object') return createBundler({ ...options, path: join(root, inlineInputName), document }).bundle()
  prepareRefs(document)
  return document
}

/**
 * Loads the document of a YAML or JSON `source` and bundles the files its `$ref`s point at. Each file or URL read lands in `sources`.
 */
export async function loadDocument(source: AdapterSource, options: LoadOptions = {}): Promise<unknown> {
  if (source.type === 'data') return loadInline(source, options)
  await assertInputExists(source.path)
  return createBundler({ ...options, path: source.path, root: source.root }).bundle()
}

/**
 * Loads a `source` in another format: `read` turns its text into data. Inline data that is not a string is returned as is.
 */
export async function loadCustom(source: AdapterSource, { read, sources = [], signal }: LoadOptions & { read: (text: string) => unknown }): Promise<unknown> {
  if (source.type === 'data' && typeof source.data !== 'string') return source.data
  if (source.type === 'path') {
    await assertInputExists(source.path)
    sources.push(source.path)
  }
  const inline = source.type === 'data' && typeof source.data === 'string' ? source.data : ''
  const text = source.type === 'path' ? await readSource(source.path, { signal }) : inline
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
