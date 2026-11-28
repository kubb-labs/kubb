import { ast, type FileNode, type InputNode, type OperationNode } from '@kubb/ast'
import type { Adapter, KubbFileProcessedContext, Parser } from '@kubb/core'
import type { CodeDeclaration, CodeIndex, CodeOperation, InputPositions } from './protocol.ts'

/** A file Kubb wrote, with its printed text. `file.path` is relative to the project root. */
export type ProcessedFile = {
  file: FileNode
  text: string
}

type Kind = CodeDeclaration['kind']

/**
 * Collects each file Kubb writes during a build, so {@link buildCodeIndex} can link the input to the generated code.
 * Pass `onFileProcessed` to the `kubb:file:processed` hook.
 */
export function createCodeIndexCollector() {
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
 * Builds the {@link CodeIndex} of a build from the files it wrote, the parsers that printed them and its input AST. Each
 * parser's `declarations` places the generated names, and the adapter's `locate` places the keys in `input`. Set
 * `positions` to `false` when the written files no longer match what Kubb printed.
 */
export function buildCodeIndex({
  files,
  parsers,
  input,
  positions,
  source,
}: {
  files: ReadonlyArray<ProcessedFile>
  parsers: ReadonlyArray<Parser>
  input: InputNode | null
  positions: boolean
  source?: { adapter: Adapter | undefined; text: string; path: string }
}): CodeIndex {
  const { operations, usedBy } = indexInput(input)
  const kindOf = createKindOf(operations)
  const parserFor = createParserLookup(parsers)
  const declarations = files.flatMap((file) => indexFile({ ...file, parser: positions ? parserFor(file.file.extname) : undefined, kindOf }))
  const pointers = [...new Set([...declarations.map((item) => item.pointer), ...operations.map((operation) => operation.pointer)])]
  const located = source && locateInInput({ ...source, pointers, kindOf })

  return { declarations, operations, usedBy, ...(located ? { input: located } : {}) }
}

/** An operation when the pointer is one of the input's operations or sits under one; a schema otherwise. */
function createKindOf(operations: ReadonlyArray<CodeOperation>): (pointer: string) => Kind {
  const pointers = new Set(operations.map((operation) => operation.pointer))
  return (pointer) => {
    for (let at = pointer; at.includes('/'); at = at.slice(0, at.lastIndexOf('/'))) {
      if (pointers.has(at)) return 'operation'
    }
    return 'schema'
  }
}

/** The parser Kubb uses for a file extension: the last one that claims it, as in core. */
function createParserLookup(parsers: ReadonlyArray<Parser>): (extname: string) => Parser | undefined {
  const byExtname = new Map(parsers.flatMap((parser) => (parser.extNames ?? []).map((extname) => [extname, parser] as const)))
  return (extname) => byExtname.get(extname as FileNode['extname'])
}

/** The operations of the input, and for each schema the operations that use it. */
function indexInput(input: InputNode | null): { operations: Array<CodeOperation>; usedBy: Record<string, Array<string>> } {
  if (!input) return { operations: [], usedBy: {} }
  const located = input.operations.filter((operation): operation is OperationNode & { pointer: string } => Boolean(operation.pointer))
  const operations = located.map(({ pointer, operationId, method, path }) => ({ pointer, operationId: operationId || undefined, method, path }))

  return { operations, usedBy: collectUsedBy(located, input.schemas) }
}

/** Every schema pointer of the input, with the pointers of the operations that use it, directly or through other schemas. */
function collectUsedBy(operations: ReadonlyArray<OperationNode & { pointer: string }>, schemas: InputNode['schemas']): Record<string, Array<string>> {
  const named = schemas.filter((schema) => schema.name && schema.pointer)
  const pointerByName = new Map(named.map((schema) => [schema.name!, schema.pointer!]))
  const usedBy: Record<string, Array<string>> = Object.fromEntries(named.map((schema) => [schema.pointer!, []]))
  for (const operation of operations) {
    for (const name of ast.graph.getUsedNames([operation], schemas)) {
      const pointer = pointerByName.get(name)
      if (pointer) usedBy[pointer]!.push(operation.pointer)
    }
  }
  return usedBy
}

/** One declaration per source of `file` that names an input key, placed where `parser` finds its name. */
function indexFile({ file, text, parser, kindOf }: ProcessedFile & { parser: Parser | undefined; kindOf: (pointer: string) => Kind }): Array<CodeDeclaration> {
  // The storage trims leading whitespace before it writes, so positions are counted in the trimmed text.
  const written = text.trimStart()
  const offsets = new Map((parser?.declarations?.(written) ?? []).toReversed().map((item) => [item.name, item.offset]))
  const lines = lineStarts(written)

  return file.sources.flatMap((source): Array<CodeDeclaration> => {
    if (!source.name || !source.pointer) return []
    const declaration: CodeDeclaration = { name: source.name, pointer: source.pointer, kind: kindOf(source.pointer), path: file.path }
    const offset = offsets.get(source.name)
    return [offset === undefined ? declaration : { ...declaration, ...toPosition(lines, offset) }]
  })
}

/**
 * Places each pointer in the input text with the adapter's `locate`. `undefined` when the adapter has no `locate` or
 * places none of them.
 */
function locateInInput({
  adapter,
  text,
  path,
  pointers,
  kindOf,
}: {
  adapter: Adapter | undefined
  text: string
  path: string
  pointers: ReadonlyArray<string>
  kindOf: (pointer: string) => Kind
}): InputPositions | undefined {
  if (!adapter?.locate) return undefined
  const starts = lineStarts(text)
  const positions: InputPositions['positions'] = {}
  try {
    for (const pointer of pointers) {
      const range = adapter.locate(text, { kind: kindOf(pointer), pointer })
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
