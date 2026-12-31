import { isRecord } from '@internals/utils'
import { ast } from '@kubb/kit'
import { dataFields, isNode } from './node-fields.ts'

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
export function createTreeChecker(input: ast.InputNode): TreeChecker {
  return new TreeChecker(input)
}
