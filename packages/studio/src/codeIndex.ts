import { ast, type FileNode, type InputNode, type OperationNode } from '@kubb/ast'
import type { Adapter, KubbBuildStartContext, KubbFileProcessedContext, Parser } from '@kubb/core'
import type { CodeDeclaration, CodeIndex, InputOperation, InputPositions } from './protocol.ts'

type Kind = CodeDeclaration['kind']

/** A generated declaration before its kind is known: kinds come from the input AST once the build ends. */
export type PlacedDeclaration = Omit<CodeDeclaration, 'kind'>

/**
 * Collects the generated declarations of a build as Kubb writes each file, so {@link buildCodeIndex} can link the input
 * to the generated code. It keeps names, pointers, paths and positions, never the file text. Pass `onBuildStart` to
 * `kubb:build:start` and `onFileProcessed` to `kubb:file:processed`. Set `placeDeclarations` to `false` when the written files
 * will not match what Kubb printed, such as after a formatter. `relativePath` turns a written path into one relative to
 * the project root.
 */
export function createCodeIndexCollector({
  placeDeclarations,
  relativePath,
}: {
  placeDeclarations: boolean
  relativePath: (root: string, filePath: string) => string
}) {
  let root = '.'
  let parserFor: (extname: string) => Parser | undefined = () => undefined
  const declarations: Array<PlacedDeclaration> = []

  return {
    onBuildStart({ config }: KubbBuildStartContext): void {
      root = config.root
      parserFor = createParserLookup(config.parsers)
    },
    onFileProcessed({ file, source }: KubbFileProcessedContext): void {
      if (!file.sources.some((item) => item.pointer)) return
      const parser = placeDeclarations ? parserFor(file.extname) : undefined
      declarations.push(...placeFileDeclarations({ file, text: source, path: relativePath(root, file.path), parser }))
    },
    get declarations(): ReadonlyArray<PlacedDeclaration> {
      return declarations
    },
  }
}

/**
 * Builds the {@link CodeIndex} of a build from the declarations the collector placed and the input AST. The adapter's
 * `locate` places the keys in `inputFile`, the spec file.
 */
export function buildCodeIndex({
  declarations,
  input,
  inputFile,
}: {
  declarations: ReadonlyArray<PlacedDeclaration>
  input: InputNode | null
  inputFile?: { adapter: Adapter | undefined; text: string; path: string }
}): CodeIndex {
  const { operations, usedBy } = indexInput(input)
  const kindOf = createKindOf(operations)
  const typed = declarations.map((declaration) => ({ ...declaration, kind: kindOf(declaration.pointer) }))
  const pointers = [...new Set([...typed.map((item) => item.pointer), ...operations.map((operation) => operation.pointer)])]
  const located = inputFile && locateInInput({ ...inputFile, pointers, kindOf })

  return { declarations: typed, operations, usedBy, ...(located ? { inputPositions: located } : {}) }
}

/** An operation when the pointer is one of the input's operations or sits under one; a schema otherwise. */
function createKindOf(operations: ReadonlyArray<InputOperation>): (pointer: string) => Kind {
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
function indexInput(input: InputNode | null): { operations: Array<InputOperation>; usedBy: Record<string, Array<string>> } {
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
function placeFileDeclarations({
  file,
  text,
  path,
  parser,
}: {
  file: FileNode
  text: string
  path: string
  parser: Parser | undefined
}): Array<PlacedDeclaration> {
  // The storage trims leading whitespace before it writes, so positions are counted in the trimmed text.
  const written = text.trimStart()
  const offsets = new Map((parser?.find?.(written) ?? []).toReversed().map((item) => [item.name, item.offset]))
  const lines = offsets.size ? lineStarts(written) : []

  return file.sources.flatMap((source): Array<PlacedDeclaration> => {
    if (!source.name || !source.pointer) return []
    const declaration = { name: source.name, pointer: source.pointer, path }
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
