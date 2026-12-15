import { type LiteralUnion, memo as storeMemo } from '@internals/utils'

export type MemoKey = LiteralUnion<`${keyof Kubb.MemoRegistry & string}:${string}`>

export type FullKey = keyof Kubb.MemoRegistry & `${string}:${string}`

export type FullKeyValue<TKey extends string> = {
  [TFull in FullKey]: TKey extends TFull | `${TFull}:${string}` ? Kubb.MemoRegistry[TFull] : never
}[FullKey]

// A full-key slot such as 'plugin-zod:printer' wins over a prefix-only one such as 'name'. The outer
// conditional distributes over a key union, so each member picks its own lookup.
export type MemoValue<TKey extends string> = TKey extends string
  ? [FullKeyValue<TKey>] extends [never]
    ? TKey extends `${infer TPrefix}:${string}`
      ? TPrefix extends keyof Kubb.MemoRegistry
        ? Kubb.MemoRegistry[TPrefix]
        : unknown
      : unknown
    : FullKeyValue<TKey>
  : never

/**
 * The build memo. Use `compute` to compute a value once, or `get`, `set` and `has` to read and
 * replace a value directly.
 */
export type Memo = {
  /**
   * @deprecated Use `memo.compute(key, compute)`. Removed in Kubb v6.
   */
  <TKey extends MemoKey, TValue extends MemoValue<TKey>>(key: TKey, compute: () => TValue): TValue
  /** Returns the value stored under `key`, or runs `compute` once and stores its result. */
  compute<TKey extends MemoKey, TValue extends MemoValue<TKey>>(key: TKey, compute: () => TValue): TValue
  get<TKey extends MemoKey>(key: TKey): MemoValue<TKey> | undefined
  set<TKey extends MemoKey>(key: TKey, value: MemoValue<TKey>): void
  has(key: MemoKey): boolean
}

/**
 * Values computed once per build, keyed by string.
 */
export class MemoStore {
  readonly #store: Map<string, unknown>

  constructor(store: Map<string, unknown> = new Map()) {
    this.#store = store
  }

  compute = (key: string, compute: () => unknown): unknown => storeMemo(this.#store, key, compute)

  get = (key: string): unknown => this.#store.get(key)

  set = (key: string, value: unknown): void => {
    this.#store.set(key, value)
  }

  has = (key: string): boolean => this.#store.has(key)
}

/**
 * Creates the build memo over `store`. The result is also callable, the form plugins used before `compute`.
 */
export function createMemo(store: Map<string, unknown>): Memo {
  const memo = new MemoStore(store)
  return Object.assign((key: string, compute: () => unknown) => memo.compute(key, compute), {
    compute: memo.compute,
    get: memo.get,
    set: memo.set,
    has: memo.has,
  }) as Memo
}
