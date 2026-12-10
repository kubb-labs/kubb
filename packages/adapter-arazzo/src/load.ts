import { dirname, normalize, resolve } from 'node:path'
import { exists, getErrorMessage, read, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import type { AdapterSource, Harness } from '@kubb/kit'
import { CORE_SCHEMA, constructFromEvents, parseEvents } from 'js-yaml'
import type { ArazzoDocument } from './types.ts'

export const urlRegExp = /^https?:\/+/i

const FETCH_TIMEOUT_MS = 30_000

type ReadSourceOptions = {
  signal?: AbortSignal
  fetch?: (url: URL, init: { signal: AbortSignal }) => Promise<Response>
  read?: (path: string) => Promise<string>
}

function isAccessRefused(error: unknown): error is InstanceType<typeof Diagnostics.Error> {
  return (error as { diagnostic?: { code?: unknown } } | null)?.diagnostic?.code === Diagnostics.code.accessRefused
}

function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function describeFetchFailure(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return describeFetchFailure(error.errors[0])
  }
  if (error instanceof Error && error.cause instanceof Error) {
    return describeFetchFailure(error.cause) || error.message
  }
  return getErrorMessage(error)
}

function helpForStatus(status: number): string {
  if (status === 401 || status === 403) {
    return 'The server refused the request. Kubb sends no credentials, so serve the document without authentication or download it and set `input` to the local file.'
  }
  if (status === 404) {
    return 'Check the URL. Open it in a browser or with `curl` to confirm it serves the Arazzo document.'
  }
  if (status >= 500) {
    return 'The server failed while serving the document. Check that it is healthy, then run Kubb again.'
  }
  return 'Open the URL in a browser or with `curl` to see what the server returns, then point `input` at a URL that serves the Arazzo document.'
}

async function fetchSource(url: URL, { signal, fetch = globalThis.fetch }: ReadSourceOptions): Promise<{ response: Response; body: string }> {
  const deadline = withTimeout(signal)
  try {
    const response = await fetch(url, { signal: deadline })
    return { response, body: response.ok ? await response.text() : '' }
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    if (isAccessRefused(error)) throw error
    const reason = deadline.aborted ? `no answer within ${FETCH_TIMEOUT_MS / 1000} seconds` : describeFetchFailure(error)
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputUnreachable,
      severity: 'error',
      message: `Cannot reach ${url.href}: ${reason}`,
      help: 'Check that the host is running and reachable from this machine. For a local server, start it and confirm the port matches the one in `input`.',
      location: { kind: 'config' },
      cause: error instanceof Error ? error : undefined,
    })
  }
}

async function readSourceText(sourcePath: string, options: ReadSourceOptions): Promise<string> {
  if (urlRegExp.test(sourcePath)) {
    const url = new URL(sourcePath)
    const { response, body } = await fetchSource(url, options)
    if (!response.ok) {
      const status = response.statusText ? `${response.status} ${response.statusText}` : String(response.status)
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `The server at ${url.href} answered with HTTP ${status} instead of the document.`,
        help: helpForStatus(response.status),
        location: { kind: 'config' },
      })
    }
    return body
  }

  return (options.read ?? read)(sourcePath)
}

/**
 * Parses JSON (when applicable) or YAML 1.2 (rejecting duplicate keys).
 */
function parseYaml(data: string, { origin, help, json = true }: { origin: string; help: string; json?: boolean }): unknown {
  if (json && /^\s*[[{]/.test(data)) {
    try {
      return JSON.parse(data) as unknown
    } catch {
      // Flow YAML can start with `{`, so fall through to YAML parsing.
    }
  }
  try {
    const events = parseEvents(data, {})
    const documents = constructFromEvents(events, { source: data, schema: CORE_SCHEMA })
    return documents[0]
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidDocument,
      severity: 'error',
      message: `Cannot parse ${origin} as JSON or YAML: ${getErrorMessage(error)}`,
      help,
      location: { kind: 'config' },
      cause: toError(error),
    })
  }
}

/** Throws `KUBB_INPUT_NOT_FOUND` when a local input path does not exist. */
async function assertInputExists(input: string): Promise<void> {
  if (urlRegExp.test(input)) return
  if (!(await exists(input))) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputNotFound,
      severity: 'error',
      message: `Cannot read the file set as \`input\` (or via \`kubb generate PATH\`): ${input}`,
      help: 'Check that the path exists and is readable, then set it as `input` or pass it as `kubb generate PATH`.',
      location: { kind: 'config' },
    })
  }
}

function invalidDocError(message: string, help: string, pointer?: string): InstanceType<typeof Diagnostics.Error> {
  return new Diagnostics.Error({
    code: Diagnostics.code.invalidDocument,
    severity: 'error',
    message,
    help,
    location: pointer ? { kind: 'document', pointer } : { kind: 'config' },
  })
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Validates that `doc` is an Arazzo 1.x document object with `info` and `workflows`. */
function assertArazzoDocument(doc: unknown, origin?: string): asserts doc is ArazzoDocument {
  const suffix = origin ? ` at ${origin}` : ''
  if (!isPlainRecord(doc)) {
    throw invalidDocError(
      `Expected an Arazzo document${suffix}, but found empty or non-object content.`,
      'Point `input` at a valid Arazzo 1.0 or 1.1 specification in YAML or JSON.',
    )
  }

  const candidate = doc as Partial<ArazzoDocument>
  if (typeof candidate.arazzo !== 'string' || !candidate.arazzo.startsWith('1.')) {
    throw invalidDocError(
      `Expected an Arazzo 1.x document${suffix}, but received version '${String(candidate.arazzo)}'.`,
      'Set `arazzo` to a 1.x version string such as `"1.0.0"` or `"1.1.0"`.',
    )
  }

  if (!isPlainRecord(candidate.info)) {
    throw invalidDocError(`Arazzo document${suffix} must declare an \`info\` object.`, 'Add an `info` block with `title` and `version`.', '#/info')
  }

  if (!Array.isArray(candidate.workflows)) {
    throw invalidDocError(
      `Arazzo document${suffix} must declare a \`workflows\` array.`,
      'Add a `workflows` array declaring at least one workflow.',
      '#/workflows',
    )
  }
}

function normalizeSourceKey(target: string): string {
  return urlRegExp.test(target) ? new URL(target).href : normalize(target)
}

export function recordSource(sources: Array<string>, target: string): string {
  const key = normalizeSourceKey(target)
  if (!sources.includes(key)) sources.push(key)
  return key
}

/**
 * Resolves a `sourceDescriptions[].url` relative to the Arazzo document's base directory or URL.
 * Intentionally ignores `$self`, because `$self` may hold a logical URI while `url` is a relative file path.
 */
export function resolveDescriptionTarget(baseLocation: string, targetUrl: string): string {
  if (urlRegExp.test(targetUrl)) return new URL(targetUrl).href
  if (urlRegExp.test(baseLocation)) return new URL(targetUrl, baseLocation).href
  return resolve(baseLocation, targetUrl)
}

/**
 * Reads and parses a JSON or YAML source file or URL. When `isRef` is true and `harness` is provided,
 * local reads go through `harness.read` and remote URL inputs refuse local files.
 */
export async function resolveTextDocument({
  target,
  parentLocation,
  isRef,
  refPointer,
  harness,
  signal,
}: {
  target: string
  parentLocation?: string
  isRef: boolean
  refPointer?: string
  harness?: Harness
  signal?: AbortSignal
}): Promise<unknown> {
  if (isRef && !urlRegExp.test(target) && parentLocation && urlRegExp.test(parentLocation)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.accessRefused,
      severity: 'error',
      message: `Refused a \`sourceDescriptions\` reference to the local file ${target}.`,
      help: 'A remote Arazzo specification cannot read local files. Serve the referenced description from a URL.',
      location: { kind: 'config' },
    })
  }

  if (!isRef && !urlRegExp.test(target)) {
    await assertInputExists(target)
  }

  const readFn = harness && isRef ? (file: string) => harness.read(file) : undefined
  const fetchFn = harness ? (url: URL, init: { signal: AbortSignal }) => harness.fetch(url, init) : undefined
  let text: string
  try {
    text = await readSourceText(target, { signal, fetch: fetchFn, read: readFn })
  } catch (error) {
    if (isRef && !urlRegExp.test(target) && (error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      throw new Diagnostics.Error({
        code: Diagnostics.code.refNotFound,
        severity: 'error',
        message: `Referenced sourceDescription file does not exist: ${target}`,
        help: 'Check that the path in `sourceDescriptions[].url` exists and is readable.',
        location: { kind: 'document', pointer: refPointer ?? '#/sourceDescriptions' },
        cause: toError(error),
      })
    }
    throw error
  }

  const pathname = urlRegExp.test(target) ? new URL(target).pathname : target
  return parseYaml(text, {
    origin: target,
    json: !/\.ya?ml$/i.test(pathname),
    help: 'Fix the syntax at the reported line, or check that the path or URL serves a valid YAML or JSON specification.',
  })
}

export type ParsedArazzoSource = {
  doc: ArazzoDocument
  baseLocation: string
  cacheKey?: string
  isRemote: boolean
}

export async function loadArazzoSource({
  source,
  sources,
  isRef,
  refPointer,
  parentLocation,
  harness,
  signal,
}: {
  source: AdapterSource
  sources: Array<string>
  isRef: boolean
  refPointer?: string
  parentLocation?: string
  harness?: Harness
  signal?: AbortSignal
}): Promise<ParsedArazzoSource> {
  if (source.type === 'data') {
    const raw =
      typeof source.data === 'string'
        ? parseYaml(source.data, {
            origin: 'the inline `input` string',
            help: 'Fix the syntax at the reported line in the inline Arazzo YAML or JSON string.',
          })
        : structuredClone(source.data)
    assertArazzoDocument(raw)
    return {
      doc: raw,
      baseLocation: source.root ?? process.cwd(),
      isRemote: false,
    }
  }

  const isRemote = urlRegExp.test(source.path)
  const key = recordSource(sources, source.path)
  const raw = await resolveTextDocument({
    target: key,
    parentLocation,
    isRef,
    refPointer,
    harness,
    signal,
  })
  assertArazzoDocument(raw, key)

  return {
    doc: raw,
    baseLocation: isRemote ? key : dirname(key),
    cacheKey: key,
    isRemote,
  }
}
