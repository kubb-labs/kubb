import { isAbsolute, relative, resolve } from 'node:path'
import { ast, type FileNode, type InputNode } from '@kubb/ast'
import type { Adapter, KubbFileProcessedContext, SourceSpan } from '@kubb/core'
import type { SourceIndex, SourceIndexEntry, SourceIndexOperation, SourceIndexSpec } from './protocol.ts'

type ProcessedFile = {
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
 * Builds the {@link SourceIndex} of a build from the files it wrote and its input AST.
 * Set `positions` to `false` when the written files no longer match what Kubb printed, such as after a formatter.
 */
export function buildSourceIndex({
  root,
  files,
  input,
  positions,
  spec,
}: {
  root: string
  files: ReadonlyArray<ProcessedFile>
  input: InputNode | null
  positions: boolean
  /**
   * The spec text and the adapter that parsed it, to place each pointer in the spec.
   */
  spec?: { adapter: Adapter | undefined; source: string; path?: string }
}): SourceIndex {
  const schemaPointers = new Set<string>()
  const pointerByName = new Map<string, string>()
  for (const schema of input?.schemas ?? []) {
    if (!schema.pointer) continue
    schemaPointers.add(schema.pointer)
    if (schema.name) pointerByName.set(schema.name, schema.pointer)
  }

  const operations: Array<SourceIndexOperation> = []
  const usedBy: Record<string, Array<string>> = {}
  for (const operation of input?.operations ?? []) {
    if (!operation.pointer) continue
    operations.push({
      pointer: operation.pointer,
      operationId: operation.operationId || undefined,
      method: operation.method,
      path: operation.path,
    })
    for (const name of ast.graph.getUsedNames([operation], input?.schemas ?? [])) {
      const pointer = pointerByName.get(name)
      if (pointer) (usedBy[pointer] ??= []).push(operation.pointer)
    }
  }
  const operationPointers = new Set(operations.map((operation) => operation.pointer))

  const kindOf = (pointer: string): SourceIndexEntry['kind'] => {
    if (operationPointers.has(pointer) || pointer.startsWith('#/paths/') || pointer.startsWith('#/webhooks/')) return 'operation'
    if (schemaPointers.has(pointer) || pointer.startsWith('#/components/')) return 'schema'
    return 'other'
  }

  const entries: Array<SourceIndexEntry> = []
  for (const { file, text, spans } of files) {
    const path = (isAbsolute(file.path) ? relative(resolve(root), file.path) : file.path).replaceAll('\\', '/')
    // The storage trims leading whitespace before it writes.
    const lead = text.length - text.trimStart().length
    const lines = positions && spans ? lineStarts(text) : undefined

    file.sources.forEach((source, index) => {
      if (!source.name || !source.pointer) return
      const entry: SourceIndexEntry = { name: source.name, pointer: source.pointer, kind: kindOf(source.pointer), path }
      const span = spans?.[index]
      if (lines && span) {
        const offset = (span.name ?? span.start) - lead
        if (offset >= 0) Object.assign(entry, toPosition(lines, offset))
      }
      entries.push(entry)
    })
  }

  const located =
    spec &&
    locateInSpec({ ...spec, pointers: [...new Set([...entries.map((entry) => entry.pointer), ...operations.map((operation) => operation.pointer)])], kindOf })
  return { entries, operations, usedBy, ...(located ? { spec: located } : {}) }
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
  kindOf,
}: {
  adapter: Adapter | undefined
  source: string
  path?: string
  pointers: ReadonlyArray<string>
  kindOf: (pointer: string) => SourceIndexEntry['kind']
}): SourceIndexSpec | undefined {
  if (!adapter?.locate) return undefined
  const starts = lineStarts(source)
  const positions: SourceIndexSpec['positions'] = {}
  const locate = (pointer: string) => {
    try {
      return adapter.locate!(source, { kind: kindOf(pointer) === 'operation' ? 'operation' : 'schema', pointer })
    } catch {
      return undefined
    }
  }
  for (const pointer of pointers) {
    const range = candidatePointers(pointer).reduce<ReturnType<typeof locate>>((found, candidate) => found ?? locate(candidate), undefined)
    if (range) positions[pointer] = toPosition(starts, range.start)
  }
  if (!Object.keys(positions).length) return undefined
  return path ? { path, positions } : { positions }
}

/**
 * The pointers to try for `pointer`, best first. An adapter can point into a shape it built, such as the `allOf` it makes
 * from `oneOf` next to `properties`, so the same pointer without its `allOf` steps comes next, then each parent key.
 */
export function candidatePointers(pointer: string): Array<string> {
  const candidates = [pointer]
  const flattened = pointer.replace(/\/allOf\/\d+(?=\/|$)/g, '')
  if (flattened !== pointer) candidates.push(flattened)
  // Parents of the flattened pointer, down to a top-level key such as `#/components/schemas/Pet`.
  const segments = flattened.split('/')
  for (let end = segments.length - 1; end > 3; end--) candidates.push(segments.slice(0, end).join('/'))
  return [...new Set(candidates)]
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
