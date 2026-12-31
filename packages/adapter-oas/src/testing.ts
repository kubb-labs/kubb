import { isRecord } from '@internals/utils'
import { ast, childName } from '@kubb/kit'

const kinds: ReadonlySet<unknown> = new Set(Object.values(ast.node.kinds))

/**
 * Tells an AST node from a plain object.
 */
function isNode(value: unknown): value is ast.Node {
  return isRecord(value) && kinds.has(value.kind)
}

/**
 * The fields that hold data copied from the spec, in which nothing is a node.
 */
const dataFields: ReadonlySet<string> = new Set(['default', 'examples', 'extensions', 'links'])

type Fields = Record<string, unknown>

/**
 * `schemas` is keyed by name and `operations` by `operationId`.
 */
export type TreeSnapshot = {
  meta: unknown
  schemas: Record<string, unknown>
  operations: Record<string, unknown>
}

const hiddenFields = new Set(['kind', 'pointer'])
// Not `auth`, since an empty one means that no credentials are needed.
const hiddenWhenEmpty = new Set(['content', 'keysToOmit', 'parameters', 'tags'])

function toRecord({ entries, label }: { entries: Array<{ name: string; key?: string; value: unknown }>; label: string }): Fields {
  if (new Set(entries.map(({ name }) => name)).size !== entries.length) throw new Error(`${label} has two entries with one name.`)

  return Object.fromEntries(entries.map(({ name, key = name, value }) => [key, value]))
}

function isHidden([key, value]: [string, unknown]): boolean {
  const isEmpty = Array.isArray(value) && value.length === 0

  return hiddenFields.has(key) || (hiddenWhenEmpty.has(key) && isEmpty)
}

function snapshotFields({ fields, isData = false }: { fields: Fields; isData?: boolean }): Fields {
  const hasNodeFields = !isData && isNode(fields)
  const shown = Object.entries(fields).filter((field) => field[1] !== undefined && !(hasNodeFields && isHidden(field)))

  return Object.fromEntries(
    shown
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [key, snapshotValue({ value, isData: isData || (hasNodeFields && dataFields.has(key)) })]),
  )
}

function snapshotValue({ value, isData }: { value: unknown; isData: boolean }): unknown {
  if (Array.isArray(value)) return value.map((item) => snapshotValue({ value: item, isData }))
  if (!isRecord(value) || value instanceof Date) return value
  if (!isData && value.kind === ast.node.kinds.schema) return snapshotSchema({ node: value as ast.SchemaNode })

  return snapshotFields({ fields: value, isData })
}

// Escapes a `?` in a name, since an unescaped one marks an optional property.
function toPropertyKey({ name, required }: ast.PropertyNode): string {
  return `${name.replace(/[\\?]/g, '\\$&')}${required ? '' : '?'}`
}

function snapshotProperty({ property, owner }: { property: ast.PropertyNode; owner: ast.SchemaNode }): { name: string; key: string; value: unknown } {
  const { name, required, schema, ...rest } = property
  const { optional, nullish } = ast.schema.applyOptionality(schema, required)
  const snapshot = snapshotSchema({ node: schema, derived: { name: childName(owner.name, name), optional, nullish } })
  const fields = snapshotFields({ fields: rest })

  return { name, key: toPropertyKey(property), value: Object.keys(fields).length > 0 ? { ...fields, schema: snapshot } : snapshot }
}

function snapshotOwnFields({ node, derived }: { node: ast.SchemaNode; derived: Fields }): Fields {
  const target = ast.ref.getName(node)
  const { type: _type, name, ref, schema: _embedded, properties: _properties, ...own }: Fields = node
  const { primitive } = ast.factory.createSchema({ type: node.type } as ast.SchemaNode)
  const { name: derivedName, ...values }: Fields = { primitive, ...derived }

  const fields = {
    ...own,
    // A value that differs from the derived one is shown, and `null` marks one that is missing.
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, own[key] === value ? undefined : (own[key] ?? null)])),
    name: name === target || name === derivedName ? undefined : name,
    ref: typeof ref === 'string' && ast.ref.getName(ref) === target ? undefined : ref,
  }

  return snapshotFields({ fields })
}

function snapshotProperties(node: ast.SchemaNode): Fields {
  if (node.type !== 'object' || node.properties.length === 0) return {}
  const entries = node.properties.map((property) => snapshotProperty({ property, owner: node }))

  return { properties: toRecord({ entries, label: `Schema \`${node.name}\`` }) }
}

function snapshotSchema({ node, derived = {} }: { node: ast.SchemaNode; derived?: Fields }): unknown {
  const target = ast.ref.getName(node)
  const fields = { ...snapshotOwnFields({ node, derived }), ...snapshotProperties(node) }
  if (Object.keys(fields).length === 0) return target ? `$${target}` : node.type

  return { ...(target ? { ref: `$${target}` } : { type: node.type }), ...fields }
}

/**
 * Turns the tree an adapter returns into a short plain object for a snapshot test.
 *
 * - `$Pet` is a ref to `Pet`, and `name?` is an optional property. A `?` in a name is written as `\?`, and a `\` as `\\`.
 * - Values that follow from the schema type or the property are left out, so a missing `name` that a property implies does not show.
 * - Each `kind` and `pointer`, the schema a ref embeds, and empty `parameters`, `content`, `tags` and `keysToOmit` are left out.
 *
 * @example
 * ```ts
 * const { node } = await adapterCustom().parse({ type: 'path', path: './spec.yaml' })
 *
 * expect(snapshotTree(node)).toMatchSnapshot()
 * ```
 */
export function snapshotTree(input: ast.InputNode): TreeSnapshot {
  const schemas = input.schemas.map((node) => ({ name: node.name ?? '', value: snapshotSchema({ node, derived: { name: node.name } }) }))
  const operations = input.operations.map(({ operationId, ...fields }) => ({ name: operationId, value: snapshotFields({ fields }) }))

  return {
    meta: snapshotValue({ value: input.meta, isData: true }),
    schemas: toRecord({ entries: schemas, label: '`schemas`' }),
    operations: toRecord({ entries: operations, label: '`operations`' }),
  }
}

type Entry = {
  value: unknown
  path: string
  // Whether the value is copied data, in which nothing is a node.
  isData: boolean
}

const nonDataTypes = new Set(['function', 'symbol', 'bigint'])

function findDuplicates(values: Array<string>): Array<string> {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value)
    seen.add(value)
  }

  return [...duplicates]
}

function describeNonData(value: unknown): string | undefined {
  if (nonDataTypes.has(typeof value)) return `a ${typeof value}`
  if (!isRecord(value) || value instanceof Date) return undefined
  const prototype = Object.getPrototypeOf(value)
  // An object from another realm has its own `Object.prototype`, so comparing with ours fails.
  if (prototype === null || Object.getPrototypeOf(prototype) === null) return undefined

  return `a \`${value.constructor?.name || 'class'}\` instance`
}

function isRef(value: unknown): value is ast.RefSchemaNode {
  return isRecord(value) && value.kind === ast.node.kinds.schema && value.type === ast.schema.types.ref
}

function getLabel({ item, index }: { item: unknown; index: string }): string {
  const label = isRecord(item) ? (item.operationId ?? item.name) : undefined

  return typeof label === 'string' && label ? label : index
}

function listChildren({ value, path, isData }: Entry & { value: object }): Array<Entry> {
  const children = Object.entries(value).map(([key, child]) => ({
    value: child,
    path: Array.isArray(value) ? `${path}[${isData ? key : getLabel({ item: child, index: key })}]` : `${path}.${key}`,
    isData: isData || (isNode(value) && dataFields.has(key)),
  }))
  // A ref keeps its target under a symbol, which `Object.entries` skips.
  const target = !isData && isRef(value) ? ast.ref.getTarget(value) : undefined

  return target ? [...children, { value: target, path: `${path}.target`, isData }] : children
}

class TreeChecker {
  readonly #input: ast.InputNode
  readonly #schemaNames: Set<unknown>
  readonly #ancestors = new Set<unknown>()
  // One object can be both a node and copied data, and only a node has refs to check.
  readonly #checkedAsNode = new Set<unknown>()
  readonly #checkedAsData = new Set<unknown>()

  constructor(input: ast.InputNode) {
    this.#input = input
    this.#schemaNames = new Set(input.schemas.map(({ name }) => name))
  }

  check(): Array<string> {
    const { schemas, operations, meta } = this.#input

    return [
      ...this.#checkSchemas(),
      ...this.#checkOperations(),
      ...this.#checkValue({ value: schemas, path: 'schemas', isData: false }),
      ...this.#checkValue({ value: operations, path: 'operations', isData: false }),
      ...this.#checkValue({ value: meta, path: 'meta', isData: true }),
    ]
  }

  #checkSchemas(): Array<string> {
    const { schemas } = this.#input
    const unnamed = schemas.flatMap(({ name }, index) => (name ? [] : [`The schema at \`schemas[${index}]\` has no \`name\`.`]))
    const duplicates = findDuplicates(schemas.flatMap(({ name }) => name ?? []))

    return [...unnamed, ...duplicates.map((name) => `Schema \`${name}\` is in \`schemas\` more than once.`)]
  }

  #checkOperations(): Array<string> {
    return this.#input.operations.flatMap(({ operationId, parameters, responses }) => {
      const keys = [
        ...parameters.map((parameter) => `${parameter.in} parameter \`${parameter.name}\``),
        ...responses.map((response) => `response \`${response.statusCode}\``),
      ]

      return findDuplicates(keys).map((key) => `Operation \`${operationId}\` has the ${key} more than once.`)
    })
  }

  #checkValue(entry: Entry): Array<string> {
    const { value, path, isData } = entry
    const checked = isData ? this.#checkedAsData : this.#checkedAsNode
    const problem = this.#describeProblem(entry)
    if (problem) return [`\`${path}\` ${problem}.`]
    if (typeof value !== 'object' || value === null || checked.has(value)) return []

    this.#ancestors.add(value)
    const problems = listChildren({ ...entry, value }).flatMap((child) => this.#checkValue(child))
    this.#ancestors.delete(value)
    checked.add(value)

    return problems
  }

  #describeProblem({ value, isData }: Entry): string | undefined {
    if (this.#ancestors.has(value)) return 'points back at a node that holds it'
    const nonData = describeNonData(value)
    if (nonData) return `holds ${nonData}, which is not plain data`
    if (isData || !isRef(value)) return undefined
    const target = ast.ref.getName(value)
    if (target === undefined) return 'is a ref without a target'

    return this.#schemaNames.has(target) ? undefined : `references \`${target}\`, which is not in \`schemas\``
  }
}

/**
 * Creates a checker that lists what plugins cannot rely on in an `InputNode`, one sentence per problem.
 */
export function createTreeChecker(input: ast.InputNode): { check(): Array<string> } {
  return new TreeChecker(input)
}
