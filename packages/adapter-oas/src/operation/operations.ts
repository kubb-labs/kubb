import { escapePointerToken, isObject } from '@internals/utils'
import { pascalCase } from '@kubb/core'
import { Diagnostics } from '@kubb/kit'
import type { Refs } from '@kubb/schema-json'
import type { Document, OperationObject, PathItemObject } from '../document/document.ts'

/**
 * HTTP methods that count as operations on an OpenAPI path item. Other keys
 * (`parameters`, `summary`, `$ref`, vendor extensions) are skipped when iterating operations.
 * `query` is the OpenAPI 3.2 field for the HTTP QUERY method (RFC 10008).
 */
export const SUPPORTED_METHODS: ReadonlySet<string> = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'])

/**
 * A single OpenAPI operation: its path, method, raw operation object and resolved path item.
 */
export type Operation = {
  path: string
  method: string
  schema: OperationObject
  pathItem: PathItemObject
}

function slugify(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Returns the operation's JSON pointer, under `additionalOperations` for an OpenAPI 3.2 method outside the fixed fields.
 */
export function getOperationPointer({ path, method }: Pick<Operation, 'path' | 'method'>): string {
  const pathPointer = `#/paths/${escapePointerToken(path)}`

  return SUPPORTED_METHODS.has(method.toLowerCase())
    ? `${pathPointer}/${method.toLowerCase()}`
    : `${pathPointer}/additionalOperations/${escapePointerToken(method)}`
}

/**
 * Returns the operation's `operationId`, falling back to `<method>_<slugified-path>` when absent.
 */
export function getOperationId({ path, method, schema }: Operation): string {
  const { operationId } = schema
  if (typeof operationId === 'string' && operationId.length > 0) {
    return operationId
  }

  return `${method}_${slugify(path).toLowerCase()}`
}

// Names come from `pascalCase(operationId)`, so `getPets_2` and `getPets2` would clash too.
function suffixed(id: string, taken: Set<string>, counts: Map<string, number>): string {
  const count = (counts.get(id) ?? 1) + 1
  counts.set(id, count)
  const candidate = `${id}_${count}`
  return taken.has(pascalCase(candidate)) ? suffixed(id, taken, counts) : candidate
}

// Two operations with one id would share every generated name and file.
function withUniqueOperationIds(operations: Array<Operation>): Array<Operation> {
  // Declared ids are reserved first, so a suffix never takes an id a later operation declares.
  const taken = new Set(
    operations.flatMap(({ schema }) => (typeof schema.operationId === 'string' && schema.operationId ? [pascalCase(schema.operationId)] : [])),
  )
  const claimed = new Set<string>()
  const counts = new Map<string, number>()

  return operations.map((operation) => {
    const operationId = getOperationId(operation)
    const name = pascalCase(operationId)
    if (!claimed.has(name)) {
      claimed.add(name)
      taken.add(name)
      return operation
    }

    const unique = suffixed(operationId, taken, counts)
    taken.add(pascalCase(unique))
    claimed.add(pascalCase(unique))
    Diagnostics.report({
      code: Diagnostics.code.duplicateOperationId,
      severity: 'warning',
      message: `operationId "${operationId}" of ${operation.method.toUpperCase()} ${operation.path} is already used, so it is renamed to "${unique}".`,
      help: 'Give each operation its own `operationId`.',
      location: { kind: 'operation', pointer: getOperationPointer(operation) },
    })

    return { ...operation, schema: { ...operation.schema, operationId: unique } }
  })
}

function isOperation(value: unknown): value is OperationObject {
  return isObject(value)
}

/**
 * Lists the operations of one path: the fixed methods first, then the OpenAPI 3.2 `additionalOperations`.
 */
function listPathOperations(path: string, pathItem: PathItemObject): Array<Operation> {
  const fixed = Object.entries(pathItem).filter(([method]) => SUPPORTED_METHODS.has(method))
  // The spec forbids a fixed method here; such an entry would also take the fixed operation's pointer.
  const additional = Object.entries(pathItem.additionalOperations ?? {}).filter(([method]) => !SUPPORTED_METHODS.has(method.toLowerCase()))

  return [...fixed, ...additional].flatMap(([method, schema]) => (isOperation(schema) ? [{ path, method, schema, pathItem }] : []))
}

/**
 * Lists the operations of every path, in document order, each with a unique `operationId`.
 * `x-` path keys and unresolvable path-item `$ref`s are skipped.
 */
export function getOperations(document: Document, refs: Refs): Array<Operation> {
  const operations = Object.entries(document.paths ?? {})
    .filter(([path]) => !path.startsWith('x-'))
    .flatMap(([path, value]) => {
      const pathItem = refs.deref<PathItemObject>(value)
      return pathItem ? listPathOperations(path, pathItem) : []
    })

  return withUniqueOperationIds(operations)
}
