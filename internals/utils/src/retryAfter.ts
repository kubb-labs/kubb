/**
 * The wait a `Retry-After` header asks for, in milliseconds. Only the delay-seconds form counts, so a
 * missing header, an HTTP date, or any other value gives `undefined`.
 *
 * @example
 * `retryAfterMs(new Headers({ 'retry-after': '3' })) // 3000`
 */
export function retryAfterMs(headers: Headers): number | undefined {
  const value = headers.get('retry-after')?.trim()
  if (!value || !/^\d+$/.test(value)) return undefined

  return Number(value) * 1000
}
