import { isRecord } from './isRecord.ts'
import { memo } from './promise.ts'
import { lineStarts, toPosition } from './text.ts'

export type Locator<TLocation> = {
  locate?: (source: string, location: TLocation) => { start: number; end: number } | undefined
}

// Diagnostics of one run share a source, so its line starts are indexed once. Splitting a large
// spec per diagnostic made code frames the slowest part of a run.
const startsBySource = memo.create<string, Array<number>>({ max: 1 })

/**
 * Where `location` sits in `source` according to its adapter: the 1-based `line` and `column`, the `length` it
 * spans, and the `lineStarts` index of `source`. `undefined` when the adapter cannot place it.
 *
 * @example
 * `const position = positionInSpec({ adapter: config.adapter, source, location: diagnostic.location })`
 */
export function positionInSpec<TLocation>({
  adapter,
  source,
  location,
}: {
  adapter: Locator<TLocation>
  source: string
  location: TLocation
}): { line: number; column: number; length: number; starts: Array<number> } | undefined {
  try {
    const range = adapter.locate?.(source, location)
    if (!range) return undefined
    const starts = memo(startsBySource, source, () => lineStarts(source))
    return { ...toPosition(starts, range.start), length: range.end - range.start, starts }
  } catch {
    return undefined
  }
}

/**
 * The path of a config's input: the string form, or its `path` field when the input is an object.
 * Returns `undefined` for an inline `data` input.
 *
 * @example
 * `getInputPath({ input: './openapi.yaml' }) // './openapi.yaml'`
 */
export function getInputPath({ input }: { input?: unknown }): string | undefined {
  if (typeof input === 'string') return input
  return isRecord(input) && typeof input.path === 'string' ? input.path : undefined
}
