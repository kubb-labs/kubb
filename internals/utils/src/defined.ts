/**
 * Returns `value`, and throws when it is `undefined` or `null`. Use it where the code around already proves the
 * value is there: a broken invariant then fails at this line, not later as an `undefined` somewhere else.
 *
 * @example
 * `const first = defined(parts[0], 'parts is not empty')`
 */
export function defined<T>(value: T, hint?: string): NonNullable<T> {
  if (value === undefined || value === null) {
    throw new Error(hint ? `Expected a value: ${hint}` : 'Expected a value')
  }

  return value
}
