import { ast } from '@kubb/ast'

type InputRule = (input: ast.InputNode) => Array<string>

function findRepeated(values: Array<string>): Array<string> {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    seen.add(value)
  }

  return [...repeated]
}

function describeOperation({ operationId }: ast.OperationNode): string {
  return `Operation \`${operationId}\``
}

function findUnnamedSchemas({ schemas }: ast.InputNode): Array<string> {
  return schemas.flatMap((schema, index) => (schema.name ? [] : [`The schema at \`schemas[${index}]\` has no \`name\`.`]))
}

function findRepeatedSchemas({ schemas }: ast.InputNode): Array<string> {
  const names = schemas.flatMap((schema) => schema.name ?? [])

  return findRepeated(names).map((name) => `Schema \`${name}\` is in \`schemas\` more than once.`)
}

function findDanglingRefs({ schemas, operations }: ast.InputNode): Array<string> {
  const names = new Set(schemas.map((schema) => schema.name))
  const owners = [
    ...schemas.map((schema) => ({ label: `Schema \`${schema.name}\``, roots: [schema] })),
    ...operations.map((operation) => ({
      label: describeOperation(operation),
      roots: ast.node.collect<ast.SchemaNode>(operation, { depth: 'shallow', schema: (schema) => schema }),
    })),
  ]

  return owners.flatMap(({ label, roots }) => {
    const targets = new Set(roots.flatMap((root) => [...ast.graph.getRefNames(root)]))

    return [...targets].filter((target) => !names.has(target)).map((target) => `${label} references \`${target}\`, which is not in \`schemas\`.`)
  })
}

function findRepeatedKeys({ operations }: ast.InputNode): Array<string> {
  return operations.flatMap((operation) => {
    const parameters = findRepeated(operation.parameters.map((parameter) => `${parameter.in} parameter \`${parameter.name}\``))
    const responses = findRepeated(operation.responses.map((response) => `response \`${response.statusCode}\``))

    return [...parameters, ...responses].map((key) => `${describeOperation(operation)} has the ${key} more than once.`)
  })
}

function findMissingPointers({ schemas, operations }: ast.InputNode): Array<string> {
  return [
    ...schemas.filter((schema) => !schema.pointer).map((schema) => `Schema \`${schema.name}\` has no \`pointer\`.`),
    ...operations.filter((operation) => !operation.pointer).map((operation) => `${describeOperation(operation)} has no \`pointer\`.`),
  ]
}

function describeOpaqueValue(value: unknown): string | null {
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return `a ${typeof value}`
  if (typeof value !== 'object' || value === null || Array.isArray(value) || value instanceof Date) return null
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
    const isRef = 'kind' in value && value.kind === ast.node.kinds.schema && 'type' in value && value.type === ast.schema.types.ref
    for (const [key, child] of Object.entries(value)) {
      // The schema a ref embeds is a copy of one in `schemas`, which is checked there.
      if (isRef && key === 'schema') continue
      const childPath = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`
      walk({ value: child, path: path ? childPath : key })
    }
    ancestors.delete(value)
    done.add(value)
  }
  walk({ value: input, path: '' })

  return problems
}

const inputRules: ReadonlyArray<InputRule> = [
  findUnnamedSchemas,
  findRepeatedSchemas,
  findDanglingRefs,
  findRepeatedKeys,
  findMissingPointers,
  findOpaqueValues,
]

/**
 * Lists everything in an adapter's `InputNode` that a plugin cannot rely on, one sentence per problem.
 */
export function findInputProblems(input: ast.InputNode): Array<string> {
  return inputRules.flatMap((rule) => rule(input))
}
