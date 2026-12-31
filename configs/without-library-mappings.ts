import { decode, encode, type SourceMapSegment } from '@jridgewell/sourcemap-codec'

export type SourceMap = { sources: Array<string | null>; names?: Array<string>; mappings: string; sourcesContent?: Array<string | null> }

/**
 * Gives an old index its new one: the next free number the first time, the same number after that.
 */
function renumber(indexes: Map<number, number>, index: number): number {
  const known = indexes.get(index)
  if (known !== undefined) return known
  indexes.set(index, indexes.size)

  return indexes.size - 1
}

/**
 * Removes the mappings into `node_modules` from a source map, with the sources and names only they used.
 * Each stretch of library code starts with a segment that maps to nothing, so a frame in it resolves
 * to no source instead of to the Kubb line before it.
 */
export function withoutLibraryMappings(map: SourceMap): SourceMap {
  const isLibrary = map.sources.map((source) => source?.includes('/node_modules/') ?? false)
  if (!isLibrary.includes(true)) return map

  const sources = new Map<number, number>()
  const names = new Map<number, number>()
  const lines = decode(map.mappings).map((line) => {
    const kept: Array<SourceMapSegment> = []
    let isInLibrary = false

    for (const segment of line) {
      const [column, source, sourceLine, sourceColumn, name] = segment
      if (source === undefined || sourceLine === undefined || sourceColumn === undefined || isLibrary[source]) {
        if (!isInLibrary) kept.push([column])
        isInLibrary = true
        continue
      }
      isInLibrary = false

      const newSource = renumber(sources, source)
      kept.push(name === undefined ? [column, newSource, sourceLine, sourceColumn] : [column, newSource, sourceLine, sourceColumn, renumber(names, name)])
    }

    return kept
  })

  return {
    ...map,
    sources: [...sources.keys()].map((index) => map.sources[index] ?? null),
    names: [...names.keys()].map((index) => map.names?.[index] ?? ''),
    mappings: encode(lines),
  }
}
