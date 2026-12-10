import prettyMs from 'pretty-ms'

/**
 * Calculates elapsed time in milliseconds from a high-resolution `process.hrtime` start time.
 * Rounds to 2 decimal places for sub-millisecond precision without noise.
 *
 * @example
 * ```ts
 * const start = process.hrtime()
 * doWork()
 * getElapsedMs(start) // 42.35
 * ```
 */
export function getElapsedMs(hrStart: [number, number]): number {
  const [seconds, nanoseconds] = process.hrtime(hrStart)
  const ms = seconds * 1000 + nanoseconds / 1e6
  return Math.round(ms * 100) / 100
}

/**
 * Converts a millisecond duration into a human-readable string in the largest fitting unit.
 * Keeps one decimal under 10 seconds and none above.
 *
 * @example
 * ```ts
 * formatMs(250)     // '250ms'
 * formatMs(1500)    // '1.5s'
 * formatMs(90000)   // '1m 30s'
 * formatMs(3723000) // '1h 2m 3s'
 * ```
 */
export function formatMs(ms: number): string {
  return prettyMs(ms, { secondsDecimalDigits: ms < 10_000 ? 1 : 0 })
}
