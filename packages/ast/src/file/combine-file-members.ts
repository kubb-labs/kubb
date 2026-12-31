/**
 * File-member merging. `combineImports` and `combineExports` deduplicate and sort the import and
 * export entries of one file, while `combineSources` deduplicates source entries in original order.
 * `combineImports` also drops imports nothing references. This works on a file's members, not on
 * schema content.
 */
import { dirname, isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { memo } from '@internals/utils'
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

function occursAsIdentifier({ source, name }: { source: string; name: string }): boolean {
  for (let index = source.indexOf(name); index !== -1; index = source.indexOf(name, index + 1)) {
    if (!isIdentifierChar(codePointBefore({ source, index })) && !isIdentifierChar(codePointAt({ source, index: index + name.length }))) return true
  }
  return false
}

/**
 * How many imports a file needs before indexing the source beats scanning it once per name.
 */
const INDEX_ABOVE_IMPORTS = 128

type Form = 'named' | 'default' | '*'

type Statement = { path: string; root?: string | undefined; form: Form; space: Space; names: Array<ModuleName> }

const importForm = (item: ModuleName): Form => (item.alias && (item.name === '*' || item.name === 'default') ? item.name : 'named')
const exportForm = (item: ModuleName): Form => (item.name === '*' ? '*' : 'named')
const label = (item: ModuleName): string => (item.alias ? `${item.name} as ${item.alias}` : item.name)

function statementKey({ path, form, space, names }: Statement): string {
  return form === 'named' ? `${path}\0named\0${space}` : `${path}\0${form}\0${names[0]?.alias ?? ''}\0${space}`
}

function toStatements(nodes: ReadonlyArray<ImportNode | ExportNode>, formOf: (item: ModuleName) => Form): Array<Statement> {
  return nodes.flatMap((node) => {
    const statements = new Map<string, Statement>()
    for (const item of getNames(node)) {
      const statement: Statement = {
        path: node.path,
        root: node.kind === 'Import' ? node.root : undefined,
        form: formOf(item),
        space: item.space ?? 'value',
        names: [],
      }
      const key = statementKey({ ...statement, names: [item] })
      const existing = statements.get(key) ?? statement
      statements.set(key, existing)
      existing.names.push(item)
    }
    return [...statements.values()]
  })
}

/**
 * Relative specifiers by `root`, then `path`. `createFile` sorts a file's imports again on every
 * merge, and the path math dominated that sort on large specs. Two levels keep the existing strings
 * as keys, so lookups reuse their hashes instead of hashing a new joined key each time.
 */
const specifierCache = memo.create<string, Map<string, string>>({ max: 10_000 })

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
  return `${form}:${space}:${specifier(statement)}:${statement.names.map(label).toSorted().join('\0')}`
}

// What a statement binds from a path, so the same name from two paths stays two.
function bindingKey(from: string, item: ModuleName): string {
  return `${from}\0${item.alias ?? item.name}`
}

function mergeStatements(statements: Array<Statement>, keep: (item: ModuleName, statement: Statement) => boolean = () => true): Array<Statement> {
  const merged = new Map<string, { statement: Statement; seen: Set<string> }>()
  const sorted = statements.map((statement) => ({ statement, key: sortKey(statement) })).toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

  for (const { statement } of sorted) {
    const key = statementKey(statement)
    const entry = merged.get(key) ?? { statement: { ...statement, names: [] }, seen: new Set<string>() }
    merged.set(key, entry)
    for (const item of statement.names) {
      const id = item.alias ?? item.name
      if (entry.seen.has(id) || !keep(item, statement)) continue
      entry.seen.add(id)
      entry.statement.names.push(item)
    }
  }

  const result = [...merged.values()].map(({ statement }) => statement)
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

  const isUsed = (importName: string): boolean =>
    !source || exportedNames.has(importName) || (identifiers ? identifiers.has(importName) : occursAsIdentifier({ source, name: importName }))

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
