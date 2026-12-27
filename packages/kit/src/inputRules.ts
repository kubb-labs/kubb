import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'
import { literalFields, nodeKinds } from './utils/nodes.ts'

type Place = {
  value: unknown
  path: string
  // Whether the value is copied data, in which nothing is a node.
  isData: boolean
}

const opaqueTypes = new Set(['function', 'symbol', 'bigint'])

function findRepeated(values: Array<string>): Array<string> {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    seen.add(value)
  }

  return [...repeated]
}

function describeOpaqueValue(value: unknown): string | null {
  if (opaqueTypes.has(typeof value)) return `a ${typeof value}`
  if (!isRecord(value) || value instanceof Date) return null
  const prototype = Object.getPrototypeOf(value)
  // An object from another realm has its own `Object.prototype`, so check the end of the chain instead of comparing.
  if (prototype === null || Object.getPrototypeOf(prototype) === null) return null

  return `a \`${value.constructor?.name || 'class'}\` instance`
}

function isRef(value: unknown): value is ast.RefSchemaNode {
  return isRecord(value) && value.kind === ast.node.kinds.schema && value.type === ast.schema.types.ref
}

function getLabel({ item, index }: { item: unknown; index: string }): string {
  const label = isRecord(item) ? (item.operationId ?? item.name) : undefined

  return typeof label === 'string' && label ? label : index
}

function listChildren({ value, path, isData }: Place & { value: object }): Array<Place> {
  const isNode = 'kind' in value && nodeKinds.has(value.kind)

  return Object.entries(value).map(([key, child]) => ({
    value: child,
    path: Array.isArray(value) ? `${path}[${isData ? key : getLabel({ item: child, index: key })}]` : `${path}.${key}`,
    isData: isData || (isNode && literalFields.has(key)),
  }))
}

class InputChecker {
  readonly #input: ast.InputNode
  readonly #names: Set<unknown>
  readonly #ancestors = new Set<unknown>()
  // One object can be both a node and copied data, and only the walk as a node checks its refs.
  readonly #doneAsNode = new Set<unknown>()
  readonly #doneAsData = new Set<unknown>()

  constructor(input: ast.InputNode) {
    this.#input = input
    this.#names = new Set(input.schemas.map(({ name }) => name))
  }

  findProblems(): Array<string> {
    const { schemas, operations, meta } = this.#input

    return [
      ...this.#checkNames(),
      ...this.#checkOperations(),
      ...this.#walk({ value: schemas, path: 'schemas', isData: false }),
      ...this.#walk({ value: operations, path: 'operations', isData: false }),
      ...this.#walk({ value: meta, path: 'meta', isData: true }),
    ]
  }

  #checkNames(): Array<string> {
    const { schemas } = this.#input
    const unnamed = schemas.flatMap(({ name }, index) => (name ? [] : [`The schema at \`schemas[${index}]\` has no \`name\`.`]))
    const repeated = findRepeated(schemas.flatMap(({ name }) => name ?? []))

    return [...unnamed, ...repeated.map((name) => `Schema \`${name}\` is in \`schemas\` more than once.`)]
  }

  #checkOperations(): Array<string> {
    return this.#input.operations.flatMap(({ operationId, parameters, responses }) => {
      const keys = [
        ...parameters.map((parameter) => `${parameter.in} parameter \`${parameter.name}\``),
        ...responses.map((response) => `response \`${response.statusCode}\``),
      ]

      return findRepeated(keys).map((key) => `Operation \`${operationId}\` has the ${key} more than once.`)
    })
  }

  #walk(place: Place): Array<string> {
    const { value, path, isData } = place
    const done = isData ? this.#doneAsData : this.#doneAsNode
    const problem = this.#describeProblem(place)
    if (problem) return [`\`${path}\` ${problem}.`]
    if (typeof value !== 'object' || value === null || done.has(value)) return []

    this.#ancestors.add(value)
    const problems = listChildren({ ...place, value }).flatMap((child) => this.#walk(child))
    this.#ancestors.delete(value)
    done.add(value)

    return problems
  }

  #describeProblem({ value, isData }: Place): string | null {
    if (this.#ancestors.has(value)) return 'points back at a node that holds it'
    const opaque = describeOpaqueValue(value)
    if (opaque) return `holds ${opaque}, which is not plain data`
    if (isData || !isRef(value)) return null
    const target = ast.ref.getName(value)
    if (target === null) return 'is a ref without a target'

    return this.#names.has(target) ? null : `references \`${target}\`, which is not in \`schemas\``
  }
}

/**
 * Creates a checker that lists everything in an adapter's `InputNode` that a plugin cannot rely on, one sentence per problem.
 */
export function createInputChecker(input: ast.InputNode): InputChecker {
  return new InputChecker(input)
}
