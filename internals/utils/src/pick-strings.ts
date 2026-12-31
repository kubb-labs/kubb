import { isRecord } from './is-record.ts'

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
