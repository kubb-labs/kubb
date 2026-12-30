/**
 * Returns the `keys` of `source` that hold a string, or `undefined` when there are none.
 */
export function pickStrings<TKey extends string>(source: unknown, keys: ReadonlyArray<TKey>): Partial<Record<TKey, string>> | undefined {
  if (!source || typeof source !== 'object') return undefined
  const entries = keys.flatMap((key) => {
    const value = (source as Record<string, unknown>)[key]
    return typeof value === 'string' ? [[key, value] as const] : []
  })
  return entries.length ? (Object.fromEntries(entries) as Partial<Record<TKey, string>>) : undefined
}
