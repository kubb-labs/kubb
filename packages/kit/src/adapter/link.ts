import { createRenamer, pascalCase } from '@internals/utils'
import { ast } from '@kubb/ast'
import { Diagnostics, type ProblemDiagnostic } from '@kubb/core'
import { dataFields, isNode, isRef } from '../utils/nodes.ts'
import { createRefNotFound } from './document.ts'

export type Tree = Pick<ast.InputNode, 'schemas' | 'operations'>

export type LinkedTree = Tree & {
  /**
   * What the link repaired, for the caller to report.
   */
  problems: Array<ProblemDiagnostic>
}

type Entry = {
  value: unknown
  // The nearest pointer above the value, which is where a problem in it is reported.
  pointer?: string
  // Whether the value is the schema a ref embeds. Its problems are reported on the schema itself.
  isEmbedded: boolean
}

type Frame = { schema: ast.SchemaNode; refs: Iterator<string> }

const noFields: ReadonlySet<string> = new Set()

function createAliasCycle({ name, pointer }: { name: string; pointer?: string }): ProblemDiagnostic {
  return {
    code: Diagnostics.code.aliasCycle,
    severity: 'warning',
    message: `${name} only refers to other schemas that lead back to it, so it is resolved to unknown.`,
    help: 'Give one of the schemas in the loop a real definition, or remove the `$ref` that closes it.',
    location: { kind: 'schema', pointer: pointer ?? `#/components/schemas/${name}` },
  }
}

function toUnknown(node: ast.RefSchemaNode): ast.SchemaNode {
  const { name: _name, ref: _ref, targetName: _targetName, schema: _schema, pattern: _pattern, primitive: _primitive, ...own } = node

  return ast.factory.createSchema({ ...own, type: ast.schema.types.unknown })
}

function toNameMap(schemas: ReadonlyArray<ast.SchemaNode>): Map<string, ast.SchemaNode> {
  const byName = new Map<string, ast.SchemaNode>()
  for (const schema of schemas) {
    if (schema.name && !byName.has(schema.name)) byName.set(schema.name, schema)
  }

  return byName
}

/**
 * Numbers a name that is taken. Names are compared in PascalCase, the form the generated identifiers use, and the first
 * schema of each name keeps it.
 */
function claimNames(schemas: ReadonlyArray<ast.SchemaNode>): Array<ast.SchemaNode> {
  const renamer = createRenamer()
  const first = new Map<string, ast.SchemaNode>()
  for (const schema of schemas) {
    if (!schema.name || first.has(pascalCase(schema.name))) continue
    first.set(pascalCase(schema.name), schema)
    renamer.reserve({ name: pascalCase(schema.name) })
  }

  return schemas.map((schema) => {
    if (!schema.name || first.get(pascalCase(schema.name)) === schema) return schema

    return { ...schema, name: renamer.assign({ name: schema.name, emits: pascalCase }) }
  })
}

/**
 * Puts each schema after the ones it references. In a loop, the schema that comes first in `schemas` closes it.
 */
function sortSchemas(schemas: ReadonlyArray<ast.SchemaNode>): Array<ast.SchemaNode> {
  const byName = toNameMap(schemas)
  const seen = new Set<ast.SchemaNode>()
  const sorted: Array<ast.SchemaNode> = []
  const frames: Array<Frame> = []

  const enter = (schema: ast.SchemaNode | undefined): void => {
    if (!schema || seen.has(schema)) return
    seen.add(schema)
    frames.push({ schema, refs: ast.graph.getRefNames(schema).values() })
  }

  // An explicit stack, so a long ref chain cannot overflow the call stack.
  for (const root of schemas) {
    enter(root)
    while (frames.length) {
      const { schema, refs } = frames.at(-1)!
      const next = refs.next()
      if (!next.done) {
        enter(byName.get(next.value))
        continue
      }
      frames.pop()
      sorted.push(schema)
    }
  }

  return sorted
}

class TreeLinker {
  readonly #schemas: Array<ast.SchemaNode>
  readonly #operations: ReadonlyArray<ast.OperationNode>
  readonly #byName: Map<string, ast.SchemaNode>
  readonly #byPointer = new Map<string, ast.SchemaNode>()
  readonly #problems: Array<ProblemDiagnostic> = []
  // Nodes can be shared, so each is linked once. One that is also embedded still needs its problems reported.
  readonly #linked = new Map<object, unknown>()
  readonly #linkedEmbedded = new Map<object, unknown>()

  constructor({ schemas, operations }: Tree) {
    this.#schemas = claimNames(schemas)
    this.#operations = operations
    this.#byName = toNameMap(this.#schemas)
    for (const schema of this.#schemas) {
      if (schema.name && schema.pointer && !this.#byPointer.has(schema.pointer)) this.#byPointer.set(schema.pointer, schema)
    }
  }

  link(): LinkedTree {
    const schemas = this.#schemas.map((schema) => this.#linkRoot(schema))
    const operations = this.#operations.map((operation) => this.#linkValue({ value: operation, isEmbedded: false }) as ast.OperationNode)

    return { schemas: sortSchemas(this.#breakAliasCycles(schemas)), operations, problems: this.#problems }
  }

  #linkRoot(schema: ast.SchemaNode): ast.SchemaNode {
    const linked = this.#linkValue({ value: schema, isEmbedded: false }) as ast.SchemaNode

    return linked === schema ? schema : { ...linked, name: schema.name }
  }

  #linkValue({ value, pointer, isEmbedded }: Entry): unknown {
    if (typeof value !== 'object' || value === null) return value
    if (Array.isArray(value)) return this.#linkItems({ value, pointer, isEmbedded })
    const linked = isEmbedded ? this.#linkedEmbedded : this.#linked
    if (linked.has(value)) return linked.get(value)

    // Set before the children, so a node that holds itself ends here.
    linked.set(value, value)
    const place = (isNode(value) && value.pointer) || pointer
    const own = isRef(value) ? this.#linkRef({ node: value, pointer: place, isEmbedded }) : value
    const next = this.#linkFields({ value: own, pointer: place, isEmbedded })
    linked.set(value, next)

    return next
  }

  #linkRef({ node, pointer, isEmbedded }: { node: ast.RefSchemaNode; pointer?: string; isEmbedded: boolean }): ast.SchemaNode {
    const target = this.#findTargetName(node)
    if (target) return target === ast.ref.getName(node) ? node : { ...node, targetName: target }
    if (!isEmbedded) this.#problems.push(createRefNotFound({ ref: node.ref ?? node.name ?? 'an unnamed ref', pointer }))

    return toUnknown(node)
  }

  // The pointer comes first, since it finds a target that got another name.
  #findTargetName(node: ast.RefSchemaNode): string | null | undefined {
    const target = this.#byPointer.get(node.ref ?? '') ?? this.#byName.get(ast.ref.getName(node) ?? '')

    return target?.name
  }

  #linkItems({ value, ...entry }: Entry & { value: Array<unknown> }): Array<unknown> {
    const items = value.map((item) => this.#linkValue({ ...entry, value: item }))

    return items.some((item, index) => item !== value[index]) ? items : value
  }

  #linkFields({ value, pointer, isEmbedded }: Entry & { value: object }): object {
    const skipped = isNode(value) ? dataFields : noFields
    const embedded = isRef(value) ? 'schema' : undefined
    const fields = value as Record<string, unknown>
    let linked = fields

    // Every node of the tree passes here, so a copy is made only when a field changes.
    for (const key in fields) {
      if (typeof fields[key] !== 'object' || skipped.has(key)) continue
      const next = this.#linkValue({ value: fields[key], pointer, isEmbedded: isEmbedded || key === embedded })
      if (next !== fields[key]) linked = { ...linked, [key]: next }
    }

    return linked
  }

  // A loop of schemas that are only a ref has no shape to print.
  #breakAliasCycles(schemas: ReadonlyArray<ast.SchemaNode>): Array<ast.SchemaNode> {
    const byName = toNameMap(schemas)

    return schemas.map((schema) => {
      if (!schema.name || !isRef(schema) || !this.#isAliasCycle({ schema, byName })) return schema
      this.#problems.push(createAliasCycle({ name: schema.name, pointer: schema.pointer }))

      return ast.factory.createSchema({ type: ast.schema.types.unknown, name: schema.name, pointer: schema.pointer })
    })
  }

  #isAliasCycle({ schema, byName }: { schema: ast.SchemaNode; byName: ReadonlyMap<string, ast.SchemaNode> }): boolean {
    const seen = new Set<ast.SchemaNode>()
    let next: ast.SchemaNode | undefined = schema
    while (next && !seen.has(next)) {
      seen.add(next)
      next = byName.get(ast.ref.getName(next) ?? '')
    }

    return next === schema
  }
}

/**
 * Makes the tree of an adapter consistent. It holds no word of a spec, so it works for every adapter.
 *
 * - A name that is taken gets a number, and the refs to it follow.
 * - A ref without a target becomes `unknown`.
 * - Schemas that only reference each other become `unknown`.
 * - Each schema comes after the ones it references.
 *
 * It changes no node in place, and a node that needs no repair is returned as it is.
 */
export function linkTree(tree: Tree): LinkedTree {
  return new TreeLinker(tree).link()
}
