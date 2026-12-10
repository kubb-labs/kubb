import {
  assertInputExists as assertLocalInputExists,
  getErrorMessage,
  isAccessRefused as isAccessRefusedError,
  readSourceText,
  toError,
  urlRegExp,
} from '@internals/utils'
import type { CreateSourceErrorFn, ReadSourceOptions } from '@internals/utils'
import { Diagnostics } from '@kubb/kit'
import { CORE_SCHEMA, constructFromEvents, parseEvents } from 'js-yaml'
import { rememberEvents } from '../sourceLocator.ts'

export { urlRegExp }
export type { ReadSourceOptions }

const toDiagnosticError: CreateSourceErrorFn = (diagnostic) => new Diagnostics.Error(diagnostic as ConstructorParameters<typeof Diagnostics.Error>[0])

/**
 * Whether `error` is a harness refusal. It checks the code, since a host may load another copy of `@kubb/core`.
 */
export function isAccessRefused(error: unknown): error is InstanceType<typeof Diagnostics.Error> {
  return isAccessRefusedError(error)
}

/**
 * Reads and parses one source file or URL referenced during bundling: YAML/JSON is parsed into an
 * object, Markdown is returned as-is (bundled inline rather than dereferenced).
 */
export async function resolveSource(sourcePath: string, { remember, ...options }: { remember?: boolean } & ReadSourceOptions = {}): Promise<object | string> {
  const data = await readSourceText(sourcePath, { ...options, docLabel: 'OpenAPI', createError: toDiagnosticError })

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
 * Parses a YAML (or JSON) spec. A syntax error throws `KUBB_INVALID_DOCUMENT` naming `origin`,
 * with the parser message, which keeps the line and column.
 *
 * With `json` (the default), a document that starts with `{` or `[` goes through `JSON.parse`
 * first, about ten times faster than `js-yaml` on a JSON spec. A duplicate key then keeps the last
 * value, as every JSON parser does. YAML flow syntax also starts with `{`, so a parse failure falls
 * through to YAML. Pass `json: false` for a source known to be YAML.
 *
 * `js-yaml` rejects duplicate keys instead of keeping the last one. Its core schema keeps
 * timestamps as strings and `<<` as a plain key, as YAML 1.2 does.
 */
export function parseYaml(
  data: string,
  { origin, help, json = true, remember = false }: { origin: string; help: string; json?: boolean; remember?: boolean },
): object {
  if (json && /^\s*[[{]/.test(data)) {
    try {
      return JSON.parse(data) as object
    } catch {
      // Not JSON, so YAML parses it below.
    }
  }
  try {
    const events = parseEvents(data, {})
    const documents = constructFromEvents(events, { source: data, schema: CORE_SCHEMA })
    if (remember && documents.length === 1) rememberEvents({ source: data, events })
    return documents[0] as object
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

/**
 * Throws a coded `KUBB_INPUT_NOT_FOUND` diagnostic when a local input path does not exist.
 * URLs are skipped: a remote input reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE`
 * from the request itself. A malformed but readable file is left for `parseDocument` to surface
 * its parse error instead.
 */
export async function assertInputExists(input: string): Promise<void> {
  return assertLocalInputExists(input, { createError: toDiagnosticError })
}
