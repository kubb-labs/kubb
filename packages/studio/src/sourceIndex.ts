import { isAbsolute, relative, resolve } from 'node:path'
import { ast, type FileNode, type InputNode } from '@kubb/ast'
import type { KubbFileProcessedContext, SourceSpan } from '@kubb/core'
import type { SourceIndex, SourceIndexEntry, SourceIndexOperation } from './protocol.ts'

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
}: {
  root: string
  files: ReadonlyArray<ProcessedFile>
  input: InputNode | null
  positions: boolean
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

  return { entries, operations, usedBy }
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
