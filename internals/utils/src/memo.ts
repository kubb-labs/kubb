export type Store<TKey, TValue> = {
  has(key: TKey): boolean
  get(key: TKey): TValue | undefined
  set(key: TKey, value: TValue): unknown
}

/**
 * Returns the value cached under `key` in `store`, computing and storing it on the first call.
 * Pass a `WeakMap` for object keys, so an entry goes away with its key, a `Map` for primitive
 * keys, or a `BoundedMap` for a cache that must not grow without end. A cached `null` or
 * `undefined` counts as a hit, so `compute` runs once per key.
 *
 * @example
 * `const refs = memo(refCache, node, () => collectRefs(node))`
 *
 * @example Many values per key
 * ```ts
 * const filesByPlugin = new Map<string, Array<string>>()
 * memo(filesByPlugin, 'plugin-ts', () => []).push('models.ts')
 * ```
 */
export function memo<TKey, TValue>(store: Store<TKey, TValue>, key: TKey, compute: () => TValue): TValue {
  const cached = store.get(key)
  if (cached !== undefined || store.has(key)) return cached as TValue
  const value = compute()
  store.set(key, value)
  return value
}

/**
 * A `Map` that empties itself before the new key that would pass `max`, which keeps a cache in a
 * long-running process from growing without end.
 *
 * @example
 * `const names = new BoundedMap<string, string>(100_000)`
 */
export class BoundedMap<TKey, TValue> extends Map<TKey, TValue> {
  readonly #max: number

  constructor(max: number) {
    super()
    this.#max = max
  }

  override set(key: TKey, value: TValue): this {
    if (this.size >= this.#max && !this.has(key)) this.clear()
    return super.set(key, value)
  }
}
