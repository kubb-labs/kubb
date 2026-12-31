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

const UNITS = [
  ['y', 31_536_000_000],
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['m', 60_000],
] as const

/**
 * Converts a millisecond duration into a human-readable string in the largest fitting unit.
 * Keeps one decimal under 10 seconds and none above. Seconds are cut off, never rounded up.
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
  // Capped, so 999.6 never prints as `1000ms`.
  if (ms < 1000) return `${ms >= 1 ? Math.min(Math.round(ms), 999) : Math.ceil(ms)}ms`

  const parts: Array<string> = []
  let rest = Math.trunc(ms)
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size)
    if (count > 0) parts.push(`${count}${unit}`)
    rest -= count * size
  }

  // Whole milliseconds keep the division exact enough that 1.5 never prints as 1.4.
  const seconds = ms < 10_000 ? Math.floor(rest / 100) / 10 : Math.floor(rest / 1000)
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`)
  return parts.join(' ')
}
