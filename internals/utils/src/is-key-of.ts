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
