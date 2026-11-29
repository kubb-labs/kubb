import { exists, getErrorMessage, read, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import { CORE_SCHEMA, YAMLException, constructFromEvents, parseEvents } from 'js-yaml'
import { rememberEvents } from '../sourceLocator.ts'

export const urlRegExp = /^https?:\/+/i

/** How long one request for a document or a `$ref` may take before Kubb gives up on it. */
const FETCH_TIMEOUT_MS = 30_000

/**
 * Options for reading a source. `signal` cancels the request. `fetch` makes the request, the global
 * `fetch` when unset, and `read` reads a local file, from disk when unset.
 */
export type ReadSourceOptions = {
  signal?: AbortSignal
  fetch?: (url: URL, init: { signal: AbortSignal }) => Promise<Response>
  read?: (path: string) => Promise<string>
}

/**
 * Whether `error` is a harness refusal. It checks the code, since a host may load another copy of `@kubb/core`.
 */
export function isAccessRefused(error: unknown): error is InstanceType<typeof Diagnostics.Error> {
  return (error as { diagnostic?: { code?: unknown } } | null)?.diagnostic?.code === Diagnostics.code.accessRefused
}

function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/**
 * Node reports every connection failure as `TypeError: fetch failed` and keeps the useful part
 * (`connect ECONNREFUSED 127.0.0.1:8000`) on `cause`, one level deeper again when a host resolves
 * to several addresses and the attempts collect into an `AggregateError`.
 */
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
    return 'Check the URL. Open it in a browser or with `curl` to confirm it serves the OpenAPI document.'
  }
  if (status >= 500) {
    return 'The server failed while serving the document. Check that it is healthy, then run Kubb again.'
  }

  return 'Open the URL in a browser or with `curl` to see what the server returns, then point `input` at a URL that serves the OpenAPI document.'
}

async function fetchSource(url: URL, { signal, fetch = globalThis.fetch }: ReadSourceOptions): Promise<{ response: Response; body: string }> {
  const deadline = withTimeout(signal)
  try {
    const response = await fetch(url, { signal: deadline })
    // The body is read here too, so a server that stalls after its headers also hits the timeout.
    return { response, body: response.ok ? await response.text() : '' }
  } catch (error) {
    // A canceled build stops here; only a timeout or a network failure is the server's problem.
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

async function readSource(sourcePath: string, options: ReadSourceOptions): Promise<string> {
  if (urlRegExp.test(sourcePath)) {
    // api-ref-bundler joins relative refs with posix normalization, collapsing `https://` to
    // `https:/`. The WHATWG URL parser restores the double slash.
    const url = new URL(sourcePath)
    const { response, body } = await fetchSource(url, options)

    if (!response.ok) {
      const status = response.statusText ? `${response.status} ${response.statusText}` : String(response.status)

      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `The server at ${url.href} answered with HTTP ${status} instead of the OpenAPI document.`,
        help: helpForStatus(response.status),
        location: { kind: 'config' },
      })
    }

    return body
  }

  return (options.read ?? read)(sourcePath)
}

/**
 * Reads and parses one source file or URL referenced during bundling: YAML/JSON is parsed into an
 * object, Markdown is returned as-is (bundled inline rather than dereferenced).
 */
export async function resolveSource(sourcePath: string, { remember, ...options }: { remember?: boolean } & ReadSourceOptions = {}): Promise<YamlValue> {
  const data = await readSource(sourcePath, options)

  if (sourcePath.toLowerCase().endsWith('.md')) {
    return data
  }

  // A URL's query string or fragment must not hide the extension.
  const pathname = urlRegExp.test(sourcePath) ? new URL(sourcePath).pathname : sourcePath

  return parseYaml(data, {
    origin: sourcePath,
    json: !/\.ya?ml$/i.test(pathname),
    help: 'Fix the syntax at the reported line, or check that `input` points at the spec and not an HTML page.',
    remember,
  })
}

/**
 * What a YAML or JSON source parses to: a mapping or list, a scalar, or `null` for an empty source.
 */
export type YamlValue = object | string | number | boolean | null

function isYamlValue(value: unknown): value is YamlValue {
  return value === null || ['object', 'string', 'number', 'boolean'].includes(typeof value)
}

/**
 * Parses a YAML (or JSON) spec. A syntax error throws `KUBB_INVALID_DOCUMENT` naming `origin`,
 * with the parser message, which keeps the line and column.
 *
 * With `json` (the default), a document that starts with `{` or `[` goes through `JSON.parse`
 * first, about ten times faster than `js-yaml` on a JSON spec. A duplicate key then keeps the last
 * value, as every JSON parser does. YAML flow syntax also starts with `{`, so a parse failure falls
 * through to YAML. Pass `json: false` for a source known to be YAML.
 *
 * `js-yaml` rejects duplicate keys instead of keeping the last one. Its core schema keeps
 * timestamps as strings and `<<` as a plain key, as YAML 1.2 does. A source with several YAML
 * documents throws, an empty one returns `null`, and a lone scalar returns that scalar.
 */
export function parseYaml(
  data: string,
  { origin, help, json = true, remember = false }: { origin: string; help: string; json?: boolean; remember?: boolean },
): YamlValue {
  if (json && /^\s*[[{]/.test(data)) {
    try {
      const parsed: unknown = JSON.parse(data)
      if (isYamlValue(parsed)) return parsed
    } catch {
      // Not JSON, so YAML parses it below.
    }
  }
  const documents = parseYamlDocuments({ data, origin, help, remember })
  if (documents.length > 1) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidDocument,
      severity: 'error',
      message: `Cannot parse ${origin}: it holds ${documents.length} YAML documents separated by \`---\`, and a spec is one document.`,
      help,
      location: { kind: 'config' },
    })
  }
  // An empty source has no document. `null` lets `assertDocument` report that it is not a spec.
  const [document = null] = documents
  return isYamlValue(document) ? document : null
}

function parseYamlDocuments({ data, origin, help, remember }: { data: string; origin: string; help: string; remember: boolean }): Array<unknown> {
  try {
    const events = parseEvents(data, {})
    const documents = constructFromEvents(events, { source: data, schema: CORE_SCHEMA })
    if (remember && documents.length === 1) rememberEvents({ source: data, events })
    return documents
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidDocument,
      severity: 'error',
      message: `Cannot parse ${origin} as JSON or YAML: ${describeYamlError(error)}`,
      help,
      location: { kind: 'config' },
      cause: toError(error),
    })
  }
}

// The reason and a 1-based line and column, without the source snippet.
function describeYamlError(error: unknown): string {
  if (!(error instanceof YAMLException) || !error.mark) return getErrorMessage(error)
  return `${error.reason} at line ${error.mark.line + 1}, column ${error.mark.column + 1}`
}

/**
 * Throws a coded `KUBB_INPUT_NOT_FOUND` diagnostic when a local input path does not exist.
 * URLs are skipped: a remote input reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE`
 * from the request itself. A malformed but readable file is left for `parseDocument` to surface
 * its parse error instead.
 */
export async function assertInputExists(input: string): Promise<void> {
  if (urlRegExp.test(input)) {
    return
  }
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
