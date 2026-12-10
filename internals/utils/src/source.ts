import { createDiagnosticError, getErrorMessage } from './errors.ts'
import { exists, read } from './fs.ts'

export const urlRegExp = /^https?:\/+/i

const FETCH_TIMEOUT_MS = 30_000

/**
 * Options for reading a source. `signal` cancels the request. `fetch` makes the request (global
 * `fetch` when unset), and `read` reads a local file (disk when unset).
 */
export type ReadSourceOptions = {
  signal?: AbortSignal
  fetch?: (url: URL, init: { signal: AbortSignal }) => Promise<Response>
  read?: (path: string) => Promise<string>
}

export type CreateSourceErrorFn = (diagnostic: {
  code: `KUBB_${string}`
  severity: 'error'
  message: string
  help?: string
  location?: { kind: 'config' }
  cause?: Error
}) => Error

/**
 * Whether `error` is a harness refusal (`KUBB_ACCESS_REFUSED`), matched structurally so copies across packages match.
 */
export function isAccessRefused(error: unknown): boolean {
  return (error as { diagnostic?: { code?: unknown } } | null)?.diagnostic?.code === 'KUBB_ACCESS_REFUSED'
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

function helpForStatus(status: number, docLabel: string): string {
  if (status === 401 || status === 403) {
    return 'The server refused the request. Kubb sends no credentials, so serve the document without authentication or download it and set `input` to the local file.'
  }
  if (status === 404) {
    return `Check the URL. Open it in a browser or with \`curl\` to confirm it serves the ${docLabel} document.`
  }
  if (status >= 500) {
    return 'The server failed while serving the document. Check that it is healthy, then run Kubb again.'
  }
  return `Open the URL in a browser or with \`curl\` to see what the server returns, then point \`input\` at a URL that serves the ${docLabel} document.`
}

async function fetchSource(
  url: URL,
  { signal, fetch = globalThis.fetch, createError = createDiagnosticError }: ReadSourceOptions & { createError?: CreateSourceErrorFn },
): Promise<{ response: Response; body: string }> {
  const deadline = withTimeout(signal)
  try {
    const response = await fetch(url, { signal: deadline })
    return { response, body: response.ok ? await response.text() : '' }
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    if (isAccessRefused(error)) throw error
    const reason = deadline.aborted ? `no answer within ${FETCH_TIMEOUT_MS / 1000} seconds` : describeFetchFailure(error)
    throw createError({
      code: 'KUBB_INPUT_UNREACHABLE',
      severity: 'error',
      message: `Cannot reach ${url.href}: ${reason}`,
      help: 'Check that the host is running and reachable from this machine. For a local server, start it and confirm the port matches the one in `input`.',
      location: { kind: 'config' },
      cause: error instanceof Error ? error : undefined,
    })
  }
}

/**
 * Reads a remote HTTP(S) URL (using `fetch` with a 30s timeout) or a local file path.
 */
export async function readSourceText(
  sourcePath: string,
  { docLabel = 'OpenAPI', createError = createDiagnosticError, ...options }: ReadSourceOptions & { docLabel?: string; createError?: CreateSourceErrorFn } = {},
): Promise<string> {
  if (urlRegExp.test(sourcePath)) {
    const url = new URL(sourcePath)
    const { response, body } = await fetchSource(url, { ...options, createError })
    if (!response.ok) {
      const status = response.statusText ? `${response.status} ${response.statusText}` : String(response.status)
      throw createError({
        code: 'KUBB_INPUT_REQUEST_FAILED',
        severity: 'error',
        message: `The server at ${url.href} answered with HTTP ${status} instead of the ${docLabel} document.`,
        help: helpForStatus(response.status, docLabel),
        location: { kind: 'config' },
      })
    }
    return body
  }

  return (options.read ?? read)(sourcePath)
}

/**
 * Throws `KUBB_INPUT_NOT_FOUND` when a local input path does not exist. HTTP(S) URLs are skipped.
 */
export async function assertInputExists(input: string, { createError = createDiagnosticError }: { createError?: CreateSourceErrorFn } = {}): Promise<void> {
  if (urlRegExp.test(input)) return
  if (!(await exists(input))) {
    throw createError({
      code: 'KUBB_INPUT_NOT_FOUND',
      severity: 'error',
      message: `Cannot read the file set as \`input\` (or via \`kubb generate PATH\`): ${input}`,
      help: 'Check that the path exists and is readable, then set it as `input` or pass it as `kubb generate PATH`.',
      location: { kind: 'config' },
    })
  }
}
