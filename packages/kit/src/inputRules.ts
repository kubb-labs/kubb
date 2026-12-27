import { isRecord } from '@internals/utils'
import { ast } from '@kubb/ast'
import { literalFields, nodeKinds } from './utils/nodes.ts'

type InputRule = (input: ast.InputNode) => Array<string>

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

function describeSchema({ schema, index }: { schema: ast.SchemaNode; index: number }): string {
  return schema.name ? `Schema \`${schema.name}\`` : `The schema at \`schemas[${index}]\``
}

function describeOperation({ operationId }: ast.OperationNode): string {
  return `Operation \`${operationId}\``
}

function findUnnamedSchemas({ schemas }: ast.InputNode): Array<string> {
  return schemas.flatMap((schema, index) => (schema.name ? [] : [`${describeSchema({ schema, index })} has no \`name\`.`]))
}

function findRepeatedSchemas({ schemas }: ast.InputNode): Array<string> {
  const names = schemas.flatMap((schema) => schema.name ?? [])

  return findRepeated(names).map((name) => `Schema \`${name}\` is in \`schemas\` more than once.`)
}

function isRef(value: object): value is ast.RefSchemaNode {
  return 'kind' in value && value.kind === ast.node.kinds.schema && 'type' in value && value.type === ast.schema.types.ref
}

function listChildren(value: object): Array<unknown> {
  const isNode = 'kind' in value && nodeKinds.has(value.kind)
  // The refs inside the schema that a ref embeds belong to its target, not to the owner of the ref.
  const isSkipped = (key: string) => (isNode && literalFields.has(key)) || (isRef(value) && key === 'schema')

  return Object.entries(value).flatMap(([key, child]) => (isSkipped(key) ? [] : [child]))
}

// `ast.graph.getRefNames` skips refs that no plugin prints, caches per node, and has no guard against a loop.
function collectRefTargets(owner: ast.SchemaNode | ast.OperationNode): Set<string | null> {
  const targets = new Set<string | null>()
  const seen = new Set<unknown>()
  const queue: Array<unknown> = [owner]

  for (const value of queue) {
    if (typeof value !== 'object' || value === null || seen.has(value)) continue
    seen.add(value)
    if (isRef(value)) targets.add(ast.ref.getName(value))
    queue.push(...listChildren(value))
  }

  return targets
}

function findDanglingRefs({ schemas, operations }: ast.InputNode): Array<string> {
  const names = new Set<string | null | undefined>(schemas.map((schema) => schema.name))
  const owners = [
    ...schemas.map((schema, index) => ({ label: describeSchema({ schema, index }), node: schema })),
    ...operations.map((operation) => ({ label: describeOperation(operation), node: operation })),
  ]

  return owners.flatMap(({ label, node }) =>
    [...collectRefTargets(node)].flatMap((target) => {
      if (target === null) return [`${label} has a ref without a target.`]

      return names.has(target) ? [] : [`${label} references \`${target}\`, which is not in \`schemas\`.`]
    }),
  )
}

function findRepeatedKeys({ operations }: ast.InputNode): Array<string> {
  return operations.flatMap((operation) => {
    const parameters = findRepeated(operation.parameters.map((parameter) => `${parameter.in} parameter \`${parameter.name}\``))
    const responses = findRepeated(operation.responses.map((response) => `response \`${response.statusCode}\``))

    return [...parameters, ...responses].map((key) => `${describeOperation(operation)} has the ${key} more than once.`)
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

function findOpaqueValues(input: ast.InputNode): Array<string> {
  const problems: Array<string> = []
  const done = new Set<unknown>()
  const ancestors = new Set<unknown>()

  function walk({ value, path }: { value: unknown; path: string }): void {
    const opaque = describeOpaqueValue(value)
    if (opaque) problems.push(`\`${path}\` holds ${opaque}, which is not plain data.`)
    if (opaque || typeof value !== 'object' || value === null) return
    if (ancestors.has(value)) {
      problems.push(`\`${path}\` points back at a node that holds it.`)
      return
    }
    if (done.has(value)) return

    ancestors.add(value)
    for (const [key, child] of Object.entries(value)) {
      const childPath = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`
      walk({ value: child, path: childPath })
    }
    ancestors.delete(value)
    done.add(value)
  }

  for (const [key, value] of Object.entries(input)) walk({ value, path: key })

  return problems
}

const inputRules: ReadonlyArray<InputRule> = [findUnnamedSchemas, findRepeatedSchemas, findDanglingRefs, findRepeatedKeys, findOpaqueValues]

/**
 * Lists everything in an adapter's `InputNode` that a plugin cannot rely on, one sentence per problem.
 */
export function findInputProblems(input: ast.InputNode): Array<string> {
  return inputRules.flatMap((rule) => rule(input))
}
