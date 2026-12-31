/**
 * File-member merging. `combineImports` and `combineExports` deduplicate and sort the import and
 * export entries of one file, while `combineSources` deduplicates source entries in original order.
 * `combineImports` also drops imports nothing references. This works on a file's members, not on
 * schema content.
 */
import { dirname, isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { BoundedMap, memo } from '@internals/utils'
import type { ExportNode, ImportNode, ModuleName, SourceNode, Space } from '../nodes/file.ts'
import { createExport, createImport } from '../nodes/import-export.ts'
import { getNames, getSpace, isExported } from './module-names.ts'

// The characters that continue a JavaScript identifier, so `éPet` and `PetStatus` are one identifier each, not a use of `Pet`.
const IDENTIFIER_RUN = /[\p{ID_Continue}$\u200C\u200D]+/gu
const IDENTIFIER_CHAR = /[\p{ID_Continue}$\u200C\u200D]/u

// Whole code points, so a surrogate pair such as `𐐀` counts as the one character it is.
function codePointBefore({ source, index }: { source: string; index: number }): string | undefined {
  return Array.from(source.slice(Math.max(0, index - 2), index)).at(-1)
}

function codePointAt({ source, index }: { source: string; index: number }): string | undefined {
  const point = source.codePointAt(index)
  return point === undefined ? undefined : String.fromCodePoint(point)
}

function isIdentifierChar(char: string | undefined): boolean {
  return char !== undefined && IDENTIFIER_CHAR.test(char)
}

// Which ASCII codes continue an identifier. Generated code is nearly all ASCII, so most checks stop here.
const asciiIdentifier = new Uint8Array(128)
for (const char of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_$') asciiIdentifier[char.charCodeAt(0)] = 1

function continuesBefore(source: string, index: number): boolean {
  if (index === 0) return false
  const code = source.charCodeAt(index - 1)
  return code < 128 ? asciiIdentifier[code] === 1 : isIdentifierChar(codePointBefore({ source, index }))
}

function continuesAt(source: string, index: number): boolean {
  if (index >= source.length) return false
  const code = source.charCodeAt(index)
  return code < 128 ? asciiIdentifier[code] === 1 : isIdentifierChar(codePointAt({ source, index }))
}

function occursAsIdentifier({ source, name }: { source: string; name: string }): boolean {
  for (let index = source.indexOf(name); index !== -1; index = source.indexOf(name, index + 1)) {
    if (!continuesBefore(source, index) && !continuesAt(source, index + name.length)) return true
  }
  return false
}

/**
 * How many imports a file needs before indexing the source beats scanning it once per name.
 */
const INDEX_ABOVE_IMPORTS = 128

type Form = 'named' | 'default' | '*'

// `key` names what one printed statement holds: the path, the form and the space, plus the alias of a default or `*` binding.
type Statement = { key: string; path: string; root?: string | undefined; form: Form; space: Space; names: Array<ModuleName> }

const importForm = (item: ModuleName): Form => (item.alias && (item.name === '*' || item.name === 'default') ? item.name : 'named')
const exportForm = (item: ModuleName): Form => (item.name === '*' ? '*' : 'named')
const label = (item: ModuleName): string => (item.alias ? `${item.name} as ${item.alias}` : item.name)

function statementKey({ path, form, space, item }: { path: string; form: Form; space: Space; item: ModuleName }): string {
  return form === 'named' ? `${path}\0named\0${space}` : `${path}\0${form}\0${item.alias ?? ''}\0${space}`
}

// The statements of one node, in the order their first name appears. A node holds a few at most, so a scan beats a map.
function nodeStatements(node: ImportNode | ExportNode, formOf: (item: ModuleName) => Form): Array<Statement> {
  const statements: Array<Statement> = []
  const root = node.kind === 'Import' ? node.root : undefined
  for (const item of getNames(node)) {
    const form = formOf(item)
    const space = item.space ?? 'value'
    const key = statementKey({ path: node.path, form, space, item })
    const existing = statements.find((statement) => statement.key === key)
    if (existing) existing.names.push(item)
    if (!existing) statements.push({ key, path: node.path, root, form, space, names: [item] })
  }
  return statements
}

function toStatements(nodes: ReadonlyArray<ImportNode | ExportNode>, formOf: (item: ModuleName) => Form): Array<Statement> {
  return nodes.flatMap((node) => nodeStatements(node, formOf))
}

/**
 * Relative specifiers by `root`, then `path`. `createFile` sorts a file's imports again on every
 * merge, and the path math dominated that sort on large specs. Two levels keep the existing strings
 * as keys, so lookups reuse their hashes instead of hashing a new joined key each time.
 */
const specifierCache = new BoundedMap<string, Map<string, string>>(10_000)

/**
 * Module specifier that imports `filePath` from the file at `root`: POSIX, relative to that file's directory, `./`-prefixed unless it climbs with `../`.
 *
 * @example
 * ```ts
 * getRelativePath('/root/src/models/pet.ts', '/root/lib/client.ts') // '../../lib/client.ts'
 * ```
 */
export function getRelativePath(root: string, filePath: string): string {
  // A relative input resolves against the working directory, so that directory is part of its key.
  const rootKey = isAbsolute(root) && isAbsolute(filePath) ? root : `${process.cwd()}\u0000${root}`
  const byPath = memo(specifierCache, rootKey, () => new Map<string, string>())
  return memo(byPath, filePath, () => {
    const specifierPath = relative(dirname(root), filePath).replaceAll('\\', '/')
    return specifierPath.startsWith('../') ? specifierPath : `./${specifierPath}`
  })
}

/** The specifier a member is written with, so sorting on it gives the same order on every OS. */
function specifier(node: { path: string; root?: string | undefined }): string {
  return node.root ? getRelativePath(node.root, node.path) : node.path
}

function sortKey(statement: Statement): string {
  const form = statement.form === 'named' ? '1' : '0'
  const space = statement.space === 'type' ? '0' : '1'
  const { names } = statement
  const [only] = names
  const labels = only !== undefined && names.length === 1 ? label(only) : names.map(label).toSorted().join('\0')
  return `${form}:${space}:${specifier(statement)}:${labels}`
}

function inSortOrder(statements: Array<Statement>): Array<Statement> {
  if (statements.length < 2) return statements
  return statements
    .map((statement) => ({ statement, key: sortKey(statement) }))
    .toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ statement }) => statement)
}

// What a statement binds from a path, so the same name from two paths stays two.
function bindingKey(from: string, item: ModuleName): string {
  return `${from}\0${item.alias ?? item.name}`
}

// `seen` holds the bound names once a statement has more than one, since most statements bind a single name.
type Merged = { statement: Statement; seen: Set<string> | undefined }

const boundName = (item: ModuleName): string => item.alias ?? item.name

function addName(entry: Merged, item: ModuleName): void {
  const { names } = entry.statement
  if (names.length > 0) {
    entry.seen ??= new Set(names.map(boundName))
    if (entry.seen.has(boundName(item))) return
    entry.seen.add(boundName(item))
  }
  names.push(item)
}

function mergeStatements(statements: Array<Statement>, keep: (item: ModuleName, statement: Statement) => boolean = () => true): Array<Statement> {
  const merged = new Map<string, Merged>()

  for (const statement of inSortOrder(statements)) {
    const entry = merged.get(statement.key) ?? { statement: { ...statement, names: [] }, seen: undefined }
    merged.set(statement.key, entry)
    for (const item of statement.names) {
      if (keep(item, statement)) addName(entry, item)
    }
  }

  const result = Array.from(merged.values(), ({ statement }) => statement).filter((statement) => statement.names.length > 0)
  // Only a file that holds both spaces can bind a name twice.
  if (!result.some(({ space }) => space === 'type') || !result.some(({ space }) => space === 'value')) return result

  // A name kept as a value also serves its type uses, so a type statement from the same path must not bind it again.
  const values = new Set(
    result.filter(({ space }) => space === 'value').flatMap((statement) => statement.names.map((item) => bindingKey(statement.path, item))),
  )
  return result
    .map((statement) =>
      statement.space === 'type' ? { ...statement, names: statement.names.filter((item) => !values.has(bindingKey(statement.path, item))) } : statement,
    )
    .filter((statement) => statement.names.length > 0)
}

/**
 * Deduplicates `SourceNode` objects by `name + export + space`, keeping the first of each
 * key. An unnamed source only drops when the same node appears twice, so markdown can repeat a
 * paragraph or a table. Returns the deduplicated array in original order.
 */
export function combineSources(sources: Array<SourceNode>): Array<SourceNode> {
  if (sources.length === 1) return [...sources]
  const seen = new Set<SourceNode | string>()
  return sources.filter((source) => {
    const key = source.name !== undefined ? `${source.name}:${isExported(source)}:${getSpace(source)}` : source
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Deduplicates and merges `ExportNode` objects: one export per path, form and space. Returns a sorted array.
 */
export function combineExports(exports: Array<ExportNode>): Array<ExportNode> {
  // Built through `createExport`, so a later `{ ...exp, names }` keeps the new names.
  return mergeStatements(toStatements(exports, exportForm)).map(({ path, names }) => createExport({ path, names }))
}

/**
 * Deduplicates and merges `ImportNode` objects, filtering out unused imports.
 *
 * Retains imports whose local name occurs in `source` as a whole identifier, or that are re-exported. A name
 * that only occurs inside a longer identifier, such as `Pet` in `PetStatus`, counts as unused. One import per path,
 * form and space. Returns a sorted, deduplicated, filtered array.
 */
export function combineImports(imports: Array<ImportNode>, exports: Array<ExportNode>, source?: string): Array<ImportNode> {
  // Build a lookup of all exported names to retain imports that are re-exported
  const exportedNames = new Set(exports.flatMap((node) => getNames(node).map((item) => item.alias ?? item.name)))
  // `createFile` re-runs on every merge into a file, so scanning the source once per import name
  // costs a heavily merged file that scan again for every fragment it already holds. Indexing pays
  // for itself there, and costs more than it saves on the small files the default output produces.
  const identifiers = source && imports.length > INDEX_ABOVE_IMPORTS ? new Set(source.match(IDENTIFIER_RUN)) : undefined

  // A name is asked about twice, once per pass below, and scanning the source for it is the costly part.
  const used = new Map<string, boolean>()
  const isUsed = (importName: string): boolean =>
    !source ||
    exportedNames.has(importName) ||
    memo(used, importName, () => (identifiers ? identifiers.has(importName) : occursAsIdentifier({ source, name: importName })))

  const statements = toStatements(
    imports.filter((node) => node.path !== node.root),
    importForm,
  )

  // Paths that keep at least one used named import. A default import from such a path is retained
  // even when its binding can't be found in `source` e.g. a generated `client` default import
  // alongside `import type { Client } from <same path>`, where merged grouped output omits the body.
  const pathsWithUsedNamedImport = new Set(
    statements.filter(({ form, names }) => form === 'named' && names.some((item) => isUsed(item.alias ?? item.name))).map(({ path }) => path),
  )
  const keep = (item: ModuleName, { form, path }: Statement) => isUsed(item.alias ?? item.name) || (form !== 'named' && pathsWithUsedNamedImport.has(path))

  return mergeStatements(statements, keep).map(({ path, root, names }) => createImport({ path, ...(root !== undefined ? { root } : {}), names }))
}
