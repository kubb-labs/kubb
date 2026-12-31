/**
 * Returns `true` for an object that is not an array.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Returns `true` for any object, arrays included, so its keys can be read without a cast.
 */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Returns `true` when `key` is an own key of `object`, and narrows `key` to the keys of its type.
 *
 * @example
 * ```ts
 * const levels = { info: 3, debug: 5 }
 * const level = isKeyOf(levels, name) ? levels[name] : levels.info
 * ```
 */
export function isKeyOf<T extends object>(object: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(object, key)
}

/**
 * Lists the own string keys of `object`, typed as the keys of its type.
 *
 * @example
 * ```ts
 * const levels = { info: 3, debug: 5 }
 * keysOf(levels) // ['info', 'debug'], typed as Array<'info' | 'debug'>
 * ```
 */
export function keysOf<T extends object>(object: T): Array<keyof T & string> {
  return Object.keys(object).filter((key): key is keyof T & string => isKeyOf(object, key))
}

/**
 * Builds a record with one entry per key, with the value `valueOf` returns for it.
 *
 * @example
 * ```ts
 * recordOf(['read', 'write'], (key) => key === 'read') // { read: true, write: false }
 * ```
 */
export function recordOf<TKey extends string, TValue>(keys: ReadonlyArray<TKey>, valueOf: (key: TKey) => TValue): Record<TKey, TValue> {
  // `Object.fromEntries` types its keys as `string`, and the entries above hold exactly `keys`.
  return Object.fromEntries(keys.map((key) => [key, valueOf(key)])) as Record<TKey, TValue>
}

/**
 * Returns the `keys` of `source` that hold a string, or `undefined` when there are none.
 */
export function pickStrings<TKey extends string>(source: unknown, keys: ReadonlyArray<TKey>): Partial<Record<TKey, string>> | undefined {
  if (!isRecord(source)) return undefined
  const entries = keys.flatMap((key) => {
    const value = source[key]
    return typeof value === 'string' ? [[key, value] as const] : []
  })
  return entries.length ? (Object.fromEntries(entries) as Partial<Record<TKey, string>>) : undefined
}

/**
 * Union of the values of an object type, such as `ValueOf<typeof nodeKinds>` for an `as const` table.
 */
export type ValueOf<T> = T[keyof T]
