/**
 * Returns `true` for a plain object that is not an array, such as `patternProperties` or a parsed JSON object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
