import { lineStarts, toPosition } from '@internals/utils'

export type Locator<TLocation> = {
  locate?: ((source: string, location: TLocation) => { start: number; end: number } | undefined) | undefined
}

// Diagnostics of one run share a source, so its line starts are indexed once. Splitting a large
// spec per diagnostic made code frames the slowest part of a run. The last string asked for is
// kept, so an equal copy of it is compared in full only once.
let last: { source: string; starts: Array<number> } | undefined

function startsOf(source: string): Array<number> {
  const starts = last?.source === source ? last.starts : lineStarts(source)
  last = { source, starts }
  return starts
}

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
    const starts = startsOf(source)
    return { ...toPosition(starts, range.start), length: range.end - range.start, starts }
  } catch {
    return undefined
  }
}

/**
 * The input of a config when it is a string: a path, a URL, or inline content. Returns `undefined` for a parsed spec.
 *
 * @example
 * `getInputPath({ input: './openapi.yaml' }) // './openapi.yaml'`
 */
export function getInputPath({ input }: { input?: unknown }): string | undefined {
  return typeof input === 'string' ? input : undefined
}
