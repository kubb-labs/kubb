/**
 * A copy of `input` without the fields that hold `null` or `undefined`, so a request reads the same whether its
 * sender left a field out, sent `null`, or sent `undefined`, which Cap'n Web carries as a present key. Only the top
 * level is copied: a `null` deeper down, such as an option Studio sets back to unset, stays. Anything that is not a
 * plain object comes back as it is, for the checks that follow to refuse.
 *
 * @example
 * ```ts
 * withoutAbsentFields({ cursor: null, limit: 20 }) // { limit: 20 }
 * ```
 */
export function withoutAbsentFields<T>(input: T): T {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input

  return Object.fromEntries(Object.entries(input).filter(([, value]) => value != null)) as T
}
