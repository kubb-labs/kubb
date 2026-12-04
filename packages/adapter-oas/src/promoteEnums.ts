import { ast, Diagnostics } from '@kubb/kit'
import { SCHEMA_REF_PREFIX } from './constants.ts'

/**
 * Collects inline enums to lift to the top level, keyed by the name the parser derived for them
 * (e.g. `PetStatusEnum`). An enum already defined as a top-level component is left as-is, and a
 * name that recurs maps to the first definition so each name yields one shared type. A later enum
 * with the same name but other values stays inline, with a warning.
 */
export function collectInlineEnums(roots: ReadonlyArray<ast.Node>, topLevelNames: ReadonlySet<string>): Map<string, ast.SchemaNode> {
  const promoted = new Map<string, ast.SchemaNode>()

  for (const root of roots) {
    const isSchemaRoot = root.kind === ast.node.kinds.schema
    for (const node of ast.node.collect<ast.SchemaNode>(root, { schema: (schemaNode) => schemaNode })) {
      if (node.type !== 'enum' || !node.name) continue
      // Skip a top-level enum component (it is already its own type) and any enum whose name a
      // component already owns.
      if (isSchemaRoot && node === root) continue
      if (topLevelNames.has(node.name)) continue
      promote(promoted, node.name, node)
    }
  }

  return promoted
}

// The values of an enum, so two enums with one derived name share a type only when they allow the same values.
function enumKey(node: ast.SchemaNode | undefined): string | undefined {
  if (node?.type !== 'enum') return undefined
  return JSON.stringify([node.primitive, node.namedEnumValues?.map(({ name, value }) => [name, value]) ?? node.enumValues])
}

function promote(promoted: Map<string, ast.SchemaNode>, name: string, node: ast.SchemaNode): void {
  const first = promoted.get(name)
  if (!first) {
    promoted.set(name, { ...node, optional: undefined, nullish: undefined })
    return
  }
  if (enumKey(first) === enumKey(node)) return
  Diagnostics.report({
    code: Diagnostics.code.pluginWarning,
    severity: 'warning',
    message: `Two inline enums get the name ${name} but allow different values, so this one stays inline instead of sharing ${name}.`,
    help: 'Give the enums the same values, or move one of them to `components.schemas` under its own name.',
    ...(node.pointer && { location: { kind: 'schema', pointer: node.pointer } }),
  })
}

/**
 * Replaces every promoted inline enum in `node` with a `ref` to its lifted definition, keeping the
 * occurrence's usage-slot and documentation fields.
 */
export function refPromotedEnums<T extends ast.Node>(node: T, promoted: ReadonlyMap<string, ast.SchemaNode>): T {
  if (promoted.size === 0) return node

  return ast.node.transform(node, {
    schema(schemaNode) {
      if (schemaNode.type !== 'enum' || !schemaNode.name) return undefined
      // An enum whose values differ from the promoted one of its name stays inline.
      if (enumKey(promoted.get(schemaNode.name)) !== enumKey(schemaNode)) return undefined

      return ast.factory.createSchema({
        type: 'ref',
        name: schemaNode.name,
        ref: `${SCHEMA_REF_PREFIX}${schemaNode.name}`,
        optional: schemaNode.optional,
        nullish: schemaNode.nullish,
        readOnly: schemaNode.readOnly,
        writeOnly: schemaNode.writeOnly,
        deprecated: schemaNode.deprecated,
        description: schemaNode.description,
        default: schemaNode.default,
        examples: schemaNode.examples,
      })
    },
  }) as T
}
