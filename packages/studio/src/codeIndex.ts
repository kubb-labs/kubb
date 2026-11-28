import { ast, type FileNode, type InputNode, type OperationNode } from '@kubb/ast'
import type { Adapter, Hookable, KubbHooks, Parser } from '@kubb/core'
import type { CodeDeclaration, CodeIndex, InputOperation, InputPositions } from './protocol.ts'

/** A generated declaration before its kind is known: kinds come from the input AST once the build ends. */
type PlacedDeclaration = Omit<CodeDeclaration, 'kind'>

export type CodeIndexerOptions = {
  /** The hooks of the build to index. */
  hooks: Hookable<KubbHooks>
  /** `false` when the written files will not match what Kubb printed, such as after a formatter. */
  placeDeclarations: boolean
  /** Turns a written path into one relative to the project root. */
  relativePath: (root: string, filePath: string) => string
}

/**
 * Links the input of a build to the generated code. It places each declaration as Kubb writes its file, and keeps
 * names, pointers, paths and positions, never the file text.
 *
 * @example
 * ```ts
 * const indexer = createCodeIndexer({ hooks, placeDeclarations: true, relativePath })
 * // run the build
 * indexer.close()
 * const codeIndex = indexer.build({ input })
 * ```
 */
export class CodeIndexer {
  readonly #placeDeclarations: boolean
  readonly #relativePath: CodeIndexerOptions['relativePath']
  readonly #declarations: Array<PlacedDeclaration> = []
  readonly #unhook: () => void
  #root = '.'
  #parsers = new Map<string, Parser>()

  constructor({ hooks, placeDeclarations, relativePath }: CodeIndexerOptions) {
    this.#placeDeclarations = placeDeclarations
    this.#relativePath = relativePath
    this.#unhook = hooks.addHooks({
      'kubb:build:start': ({ config }) => {
        this.#root = config.root
        // The last parser that claims an extension wins, as in core.
        this.#parsers = new Map(config.parsers.flatMap((parser) => (parser.extNames ?? []).map((extname) => [extname, parser] as const)))
      },
      'kubb:file:processed': ({ file, source }) => this.#add(file, source),
    })
  }

  /** Stops listening to the build. Safe to call twice. */
  close(): void {
    this.#unhook()
  }

  /** The {@link CodeIndex} of the build. The adapter's `locate` places the keys in `inputFile`, the spec file. */
  build({ input, inputFile }: { input: InputNode | null; inputFile?: { adapter: Adapter | undefined; text: string; path: string } }): CodeIndex {
    const { operations, usedBy } = indexInput(input)
    const kindOf = createKindOf(operations)
    const declarations = this.#declarations.map((declaration) => ({ ...declaration, kind: kindOf(declaration.pointer) }))
    const pointers = [...new Set([...declarations.map((item) => item.pointer), ...operations.map((operation) => operation.pointer)])]
    const inputPositions = inputFile && locate({ ...inputFile, pointers, kindOf })

    return { declarations, operations, usedBy, ...(inputPositions && { inputPositions }) }
  }

  /** One declaration per source of `file` that names an input key, placed where the file's parser finds its name. */
  #add(file: FileNode, text: string): void {
    if (!file.sources.some((item) => item.pointer)) return
    const positionOf = findPositions(text, this.#placeDeclarations ? this.#parsers.get(file.extname) : undefined)
    const path = this.#relativePath(this.#root, file.path)

    for (const { name, pointer } of file.sources) {
      if (name && pointer) this.#declarations.push({ name, pointer, path, ...positionOf(name) })
    }
  }
}

export function createCodeIndexer(options: CodeIndexerOptions): CodeIndexer {
  return new CodeIndexer(options)
}

/** An operation when the pointer is one of the input's operations or sits under one; a schema otherwise. */
function createKindOf(operations: ReadonlyArray<InputOperation>): (pointer: string) => CodeDeclaration['kind'] {
  const pointers = new Set(operations.map((operation) => operation.pointer))
  return (pointer) => {
    for (let at = pointer; at.includes('/'); at = at.slice(0, at.lastIndexOf('/'))) {
      if (pointers.has(at)) return 'operation'
    }
    return 'schema'
  }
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

/**
 * Places each pointer in the input text with the adapter's `locate`. `undefined` when the adapter has no `locate` or
 * places none of them.
 */
function locate({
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
  kindOf: (pointer: string) => CodeDeclaration['kind']
}): InputPositions | undefined {
  if (!adapter?.locate) return undefined
  const positionOf = createPositionOf(text)
  const positions: InputPositions['positions'] = {}
  try {
    for (const pointer of pointers) {
      const range = adapter.locate(text, { kind: kindOf(pointer), pointer })
      if (range) positions[pointer] = positionOf(range.start)
    }
  } catch {
    // A third-party adapter's `locate` must not fail a generation that already finished.
    return undefined
  }
  if (!Object.keys(positions).length) return undefined
  return { path, positions }
}

/** The position of each name that `parser` finds in `text`, as the storage writes it. */
function findPositions(text: string, parser: Parser | undefined): (name: string) => { line: number; column: number } | undefined {
  // The storage trims leading whitespace before it writes, so positions are counted in the trimmed text.
  const written = text.trimStart()
  const found = parser?.find?.(written)
  if (!found?.length) return () => undefined
  const offsets = new Map(found.toReversed().map((item) => [item.name, item.offset]))
  const positionOf = createPositionOf(written)
  return (name) => {
    const offset = offsets.get(name)
    return offset === undefined ? undefined : positionOf(offset)
  }
}

/** Turns a UTF-16 offset in `text` into a 1-based line and column. */
function createPositionOf(text: string): (offset: number) => { line: number; column: number } {
  const starts = [0]
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) starts.push(index + 1)

  return (offset) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return { line: low + 1, column: offset - starts[low]! + 1 }
  }
}
