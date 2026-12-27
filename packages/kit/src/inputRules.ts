import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'
import { literalFields, nodeKinds } from './utils/nodes.ts'

type Place = {
  value: unknown
  path: string
  /**
   * Whether the value is copied data, in which nothing is a node.
   */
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

function findUnnamedSchemas({ schemas }: ast.InputNode): Array<string> {
  return schemas.flatMap(({ name }, index) => (name ? [] : [`The schema at \`schemas[${index}]\` has no \`name\`.`]))
}

function findRepeatedSchemas({ schemas }: ast.InputNode): Array<string> {
  const names = schemas.flatMap((schema) => schema.name ?? [])

  return findRepeated(names).map((name) => `Schema \`${name}\` is in \`schemas\` more than once.`)
}

function findRepeatedKeys({ operations }: ast.InputNode): Array<string> {
  return operations.flatMap(({ operationId, parameters, responses }) => {
    const keys = [
      ...parameters.map((parameter) => `${parameter.in} parameter \`${parameter.name}\``),
      ...responses.map((response) => `response \`${response.statusCode}\``),
    ]

    return findRepeated(keys).map((key) => `Operation \`${operationId}\` has the ${key} more than once.`)
  })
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

function describeProblem({ value, isData, names }: Pick<Place, 'value' | 'isData'> & { names: Set<unknown> }): string | null {
  const opaque = describeOpaqueValue(value)
  if (opaque) return `holds ${opaque}, which is not plain data`
  if (isData || !isRef(value)) return null
  const target = ast.ref.getName(value)
  if (target === null) return 'is a ref without a target'

  return names.has(target) ? null : `references \`${target}\`, which is not in \`schemas\``
}

function getLabel({ item, index }: { item: unknown; index: string }): string {
  const label = isRecord(item) ? (item.operationId ?? item.name) : undefined

  return typeof label === 'string' ? label : index
}

function listChildren({ value, path, isData }: Place & { value: object }): Array<Place> {
  const isNode = 'kind' in value && nodeKinds.has(value.kind)

  return Object.entries(value).map(([key, child]) => ({
    value: child,
    path: Array.isArray(value) ? `${path}[${isData ? key : getLabel({ item: child, index: key })}]` : `${path}.${key}`,
    isData: isData || (isNode && literalFields.has(key)),
  }))
}

function findBrokenValues(input: ast.InputNode): Array<string> {
  const names = new Set<unknown>(input.schemas.map(({ name }) => name))
  const problems: Array<string> = []
  const ancestors = new Set<unknown>()
  // One object can be both a node and copied data, and only the walk as a node checks its refs.
  const doneAsNode = new Set<unknown>()
  const doneAsData = new Set<unknown>()

  function walk(place: Place): void {
    const { value, path, isData } = place
    const done = isData ? doneAsData : doneAsNode
    const problem = ancestors.has(value) ? 'points back at a node that holds it' : describeProblem({ value, isData, names })
    if (problem) problems.push(`\`${path}\` ${problem}.`)
    if (problem || typeof value !== 'object' || value === null || done.has(value)) return

    ancestors.add(value)
    for (const child of listChildren({ ...place, value })) walk(child)
    ancestors.delete(value)
    done.add(value)
  }

  walk({ value: input.schemas, path: 'schemas', isData: false })
  walk({ value: input.operations, path: 'operations', isData: false })
  walk({ value: input.meta, path: 'meta', isData: true })

  return problems
}

/**
 * Lists everything in an adapter's `InputNode` that a plugin cannot rely on, one sentence per problem.
 */
export function findInputProblems(input: ast.InputNode): Array<string> {
  return [findUnnamedSchemas, findRepeatedSchemas, findRepeatedKeys, findBrokenValues].flatMap((rule) => rule(input))
}
