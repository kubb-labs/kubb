import { isRecord } from './is-record.ts'
import { redactUrls } from './url.ts'

/**
 * Coerces an unknown thrown value to an `Error` instance.
 * Returns the value as-is when it is already an `Error`; otherwise wraps it with `String(value)`.
 * A value that cannot be read or turned into a string, such as `Object.create(null)` or a revoked proxy, gives a fixed message.
 *
 * @example
 * ```ts
 * try { ... } catch(err) {
 *   throw new Error('Build failed', { cause: toError(err) })
 * }
 * ```
 */
export function toError(value: unknown): Error {
  try {
    return value instanceof Error ? value : new Error(String(value))
  } catch {
    return new Error('Unknown error')
  }
}

/**
 * The `code` of a thrown value, such as `ENOENT` on a Node system error, and `undefined` when it has none.
 *
 * @example
 * ```ts
 * try { ... } catch (error) {
 *   if (getErrorCode(error) !== 'ENOENT') throw error
 * }
 * ```
 */
export function getErrorCode(value: unknown): string | undefined {
  return isRecord(value) && typeof value['code'] === 'string' ? value['code'] : undefined
}

/**
 * Extracts a human-readable message from any thrown value.
 *
 * @example
 * ```ts
 * getErrorMessage(new Error('oops')) // 'oops'
 * getErrorMessage('plain string')    // 'plain string'
 * ```
 */
export function getErrorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value)
}

/**
 * Node reports every connection failure as `TypeError: fetch failed` and keeps the useful part
 * (`connect ECONNREFUSED 127.0.0.1:8000`) on `cause`, one level deeper again when a host resolves
 * to several addresses and the attempts collect into an `AggregateError`.
 *
 * Node quotes a URL that holds credentials in full, so every URL in the result is redacted.
 */
export function describeFetchFailure(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return describeFetchFailure(error.errors[0])
  }
  if (error instanceof Error && error.cause instanceof Error) {
    return describeFetchFailure(error.cause) || redactUrls(error.message)
  }

  return redactUrls(getErrorMessage(error))
}

/**
 * Returns `error` followed by every error in its `cause` chain, outermost first. Stops at a
 * non-`Error` cause or a cycle.
 *
 * @example
 * ```ts
 * getErrorChain(new Error('Config failed loading', { cause: new Error('boom') })).map((error) => error.message)
 * // ['Config failed loading', 'boom']
 * ```
 */
export function getErrorChain(error: unknown): Array<Error> {
  const chain: Array<Error> = []
  for (let current = error; current instanceof Error && !chain.includes(current); current = current.cause) {
    chain.push(current)
  }
  return chain
}

/**
 * Builds an error that `Diagnostics.isError` from `@kubb/core` reads as a `Diagnostics.Error` with
 * `code`, without importing `@kubb/core` at run time. Use it in packages that only take core as a
 * type or peer dependency, so the CLI shows the code and `help` instead of `KUBB_UNKNOWN`.
 *
 * @example
 * ```ts
 * throw createDiagnosticError({ code: 'KUBB_MODULE_NOT_FOUND', message: 'Install typescript', cause })
 * ```
 */
export function createDiagnosticError({ code, message, help, cause }: { code: `KUBB_${string}`; message: string; help?: string; cause?: Error }): Error {
  const error = new Error(message, { cause })
  error.name = 'DiagnosticError'
  return Object.assign(error, { diagnostic: { code, severity: 'error' as const, message, ...(help ? { help } : {}), ...(cause ? { cause } : {}) } })
}
