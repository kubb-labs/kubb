import { ast, type FileNode, type InputNode, type OperationNode } from '@kubb/ast'
import type { Adapter, KubbFileProcessedContext } from '@kubb/core'
import { parse, type ProgramStatement } from 'yuku'
import type { SourceIndex, SourceIndexEntry, SourceIndexOperation, SourceIndexSpec } from './protocol.ts'

/** A file Kubb wrote, with its printed text. `file.path` is relative to the project root. */
export type ProcessedFile = {
  file: FileNode
  text: string
}

/**
 * Collects each file Kubb writes during a build, so {@link buildSourceIndex} can link the spec to the generated code.
 * Pass `onFileProcessed` to the `kubb:file:processed` hook.
 */
export function createSourceIndexCollector() {
  const files = new Map<string, ProcessedFile>()

  return {
    onFileProcessed({ file, source }: KubbFileProcessedContext): void {
      if (file.sources.some((item) => item.pointer)) files.set(file.path, { file, text: source })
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

/** One entry per source of `file` that names a spec key, placed at its declared name when `positions` is set. */
function indexFile({ file, text, positions }: ProcessedFile & { positions: boolean }): Array<SourceIndexEntry> {
  // The storage trims leading whitespace before it writes, so positions are counted in the trimmed text.
  const written = text.trimStart()
  const names = positions ? declaredNames(written) : new Map<string, number>()
  const lines = lineStarts(written)

  return file.sources.flatMap((source): Array<SourceIndexEntry> => {
    if (!source.name || !source.pointer) return []
    const entry: SourceIndexEntry = { name: source.name, pointer: source.pointer, kind: kindOf(source.pointer), path: file.path }
    const offset = names.get(source.name)
    return [offset === undefined ? entry : { ...entry, ...toPosition(lines, offset) }]
  })
}

/** Where each top-level declaration's name starts in `text`, such as `Pet` in `export type Pet = {`. Empty when `text` is not TypeScript. */
function declaredNames(text: string): Map<string, number> {
  const names = new Map<string, number>()
  try {
    for (const id of parse(text, { lang: 'ts', sourceType: 'module' }).program.body.flatMap(declaredIds)) {
      if (!names.has(id.name)) names.set(id.name, id.start)
    }
  } catch {
    // A file that is not TypeScript, such as JSON or Markdown, has no declarations to place.
  }
  return names
}

/** The identifiers a top-level statement declares, looking through `export`. */
function declaredIds(statement: ProgramStatement): Array<{ name: string; start: number }> {
  const node = 'declaration' in statement && statement.declaration ? statement.declaration : statement
  const ids: Array<unknown> = 'declarations' in node ? node.declarations.map((item) => item.id) : ['id' in node ? node.id : null]
  return ids.filter(isIdentifier)
}

const isIdentifier = (node: unknown): node is { name: string; start: number } =>
  typeof node === 'object' && node !== null && 'name' in node && typeof node.name === 'string'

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
