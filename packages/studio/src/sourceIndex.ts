import { ast, type FileNode, type InputNode, type OperationNode } from '@kubb/ast'
import type { Adapter, KubbFileProcessedContext, SourceSpan } from '@kubb/core'
import type { SourceIndex, SourceIndexEntry, SourceIndexOperation, SourceIndexSpec } from './protocol.ts'

/** A file Kubb wrote, with its printed text and where each source sits in it. `file.path` is relative to the project root. */
export type ProcessedFile = {
  file: FileNode
  text: string
  spans: Array<SourceSpan | null> | undefined
}

/**
 * Collects each file Kubb writes during a build, so {@link buildSourceIndex} can link the spec to the generated code.
 * Pass `onFileProcessed` to the `kubb:file:processed` hook.
 */
export function createSourceIndexCollector() {
  const files = new Map<string, ProcessedFile>()

  return {
    onFileProcessed({ file, source, spans }: KubbFileProcessedContext): void {
      if (file.sources.some((item) => item.pointer)) files.set(file.path, { file, text: source, spans })
    },
    get files(): ReadonlyArray<ProcessedFile> {
      return [...files.values()]
    },
  }
}

/**
 * Builds the {@link SourceIndex} of a build from the files it wrote and its input AST. Set `positions` to `false` when
 * the written files no longer match what Kubb printed. `spec` holds the spec text and its adapter, to place each pointer.
 */
export function buildSourceIndex({
  files,
  input,
  positions,
  spec,
}: {
  files: ReadonlyArray<ProcessedFile>
  input: InputNode | null
  positions: boolean
  spec?: { adapter: Adapter | undefined; source: string; path: string }
}): SourceIndex {
  const { operations, usedBy } = indexInput(input)
  const entries = files.flatMap((file) => indexFile({ ...file, positions }))
  const pointers = [...new Set([...entries.map((entry) => entry.pointer), ...operations.map((operation) => operation.pointer)])]
  const located = spec && locateInSpec({ ...spec, pointers })

  return { entries, operations, usedBy, ...(located ? { spec: located } : {}) }
}

/** An operation sits under `paths` or `webhooks`; any other pointer the adapter sets names a schema. */
const kindOf = (pointer: string): SourceIndexEntry['kind'] => (/^#\/(paths|webhooks)\//.test(pointer) ? 'operation' : 'schema')

/** The operations of the input, and for each schema the operations that use it. */
function indexInput(input: InputNode | null): { operations: Array<SourceIndexOperation>; usedBy: Record<string, Array<string>> } {
  if (!input) return { operations: [], usedBy: {} }
  const located = input.operations.filter((operation): operation is OperationNode & { pointer: string } => Boolean(operation.pointer))
  const operations = located.map(({ pointer, operationId, method, path }) => ({ pointer, operationId: operationId || undefined, method, path }))

  return { operations, usedBy: collectUsedBy(located, input.schemas) }
}

/** Schema pointer to the pointers of the operations that use the schema, directly or through other schemas. */
function collectUsedBy(operations: ReadonlyArray<OperationNode & { pointer: string }>, schemas: InputNode['schemas']): Record<string, Array<string>> {
  const pointerByName = new Map(schemas.filter((schema) => schema.name && schema.pointer).map((schema) => [schema.name!, schema.pointer!]))
  const usedBy: Record<string, Array<string>> = {}
  for (const operation of operations) {
    for (const name of ast.graph.getUsedNames([operation], schemas)) {
      const pointer = pointerByName.get(name)
      if (pointer) (usedBy[pointer] ??= []).push(operation.pointer)
    }
  }
  return usedBy
}

/** One entry per source of `file` that names a spec key, placed in the file when `positions` is set. */
function indexFile({ file, text, spans, positions }: ProcessedFile & { positions: boolean }): Array<SourceIndexEntry> {
  // The storage trims leading whitespace before it writes, so positions are counted in the trimmed text.
  const lead = text.length - text.trimStart().length
  const lines = positions && spans ? lineStarts(text.slice(lead)) : undefined

  return file.sources.flatMap((source, index): Array<SourceIndexEntry> => {
    if (!source.name || !source.pointer) return []
    const entry: SourceIndexEntry = { name: source.name, pointer: source.pointer, kind: kindOf(source.pointer), path: file.path }
    const span = spans?.[index]
    const offset = span ? (span.name ?? span.start) - lead : -1
    return [lines && offset >= 0 ? { ...entry, ...toPosition(lines, offset) } : entry]
  })
}

/**
 * Places each pointer in the spec text with the adapter's `locate`. `undefined` when the adapter has no `locate` or
 * places none of them.
 */
function locateInSpec({
  adapter,
  source,
  path,
  pointers,
}: {
  adapter: Adapter | undefined
  source: string
  path: string
  pointers: ReadonlyArray<string>
}): SourceIndexSpec | undefined {
  if (!adapter?.locate) return undefined
  const starts = lineStarts(source)
  const positions: SourceIndexSpec['positions'] = {}
  try {
    for (const pointer of pointers) {
      const range = adapter.locate(source, { kind: kindOf(pointer), pointer })
      if (range) positions[pointer] = toPosition(starts, range.start)
    }
  } catch {
    // A third-party adapter's `locate` must not fail a generation that already finished.
    return undefined
  }
  if (!Object.keys(positions).length) return undefined
  return { path, positions }
}

function lineStarts(text: string): Array<number> {
  const starts = [0]
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) starts.push(index + 1)
  return starts
}

function toPosition(starts: ReadonlyArray<number>, offset: number): { line: number; column: number } {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (starts[middle]! <= offset) low = middle
    else high = middle - 1
  }
  return { line: low + 1, column: offset - starts[low]! + 1 }
}
