import { hash } from 'node:crypto'
import { escapePointerToken, isRecord } from '@internals/utils'
import { ast, childName } from '@kubb/kit'
import { dump } from 'js-yaml'

type Fields = Record<string, unknown>

type SchemaPosition = {
  name?: string | null
  pointer?: string
  required?: boolean
}

type PrintInputOptions = {
  input: ast.InputNode
  /**
   * Picks the schemas and operations to print. `tree` always covers all of them.
   */
  isShown?: (node: ast.SchemaNode | ast.OperationNode) => boolean
  /**
   * Names of the schemas that an option leaves out of the tree.
   */
  removed?: Array<string>
}

const memberKeywords: Partial<Record<ast.SchemaNode['type'], string>> = { union: 'anyOf', intersection: 'allOf' }
const nodeKinds = new Set<unknown>(Object.values(ast.node.kinds))
// These hold schemas at a place that their field name does not give.
const unplacedKeys = new Set(['conditionals', 'contains', 'memberOf', 'rest'])

function isFields(value: unknown): value is Fields {
  return isRecord(value) && !(value instanceof Date)
}

function sortKeys(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

function toCanonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toCanonical)
  if (!isFields(value)) return value

  return sortKeys(Object.fromEntries(Object.entries(value).map(([key, child]) => [key, toCanonical(child)])))
}

function omitExpected({ fields, expected }: { fields: Fields; expected: Fields }): Fields {
  const kept = Object.entries(fields).filter(([key, value]) => value !== undefined && value !== expected[key])
  const unset = Object.keys(expected).filter((key) => expected[key] !== undefined && fields[key] === undefined)

  return { ...sortKeys(Object.fromEntries(kept)), ...(unset.length > 0 && { unset }) }
}

function joinPointer({ pointer, tokens }: { pointer: string | undefined; tokens: Array<string | number> }): string | undefined {
  if (!pointer || tokens.includes('')) return undefined

  return [pointer, ...tokens.map((token) => escapePointerToken(String(token)))].join('/')
}

function toMemberTokens({ node, index }: { node: ast.SchemaNode; index: number }): Array<string | number> {
  if (node.type === 'not') return ['not']
  if (node.type === 'union' && node.strategy === 'one') return ['oneOf', index]

  return [memberKeywords[node.type] ?? 'members', index]
}

function printProperty({ property, owner, pointer }: { property: ast.PropertyNode; owner: ast.SchemaNode; pointer?: string }): [string, unknown] {
  const { kind: _kind, name, required, schema, ...rest } = property
  const position = { name: childName(owner.name, name), required, pointer: joinPointer({ pointer, tokens: ['properties', name] }) }
  const printed = printSchema({ node: schema, position })
  const fields = omitExpected({ fields: rest, expected: {} })

  return [required ? name : `${name}?`, Object.keys(fields).length > 0 ? { ...fields, schema: printed } : printed]
}

function printChildren({ node, pointer }: { node: ast.SchemaNode; pointer?: string }): Fields {
  if (node.type === 'object') {
    const entries = node.properties.map((property) => printProperty({ property, owner: node, pointer }))
    const properties = Object.fromEntries(entries)
    if (Object.keys(properties).length !== entries.length) throw new Error(`${node.name ?? pointer} has two properties with one name`)

    return { properties }
  }

  if (node.type === 'array') {
    const items = node.items?.map((item) => printSchema({ node: item, position: { pointer: joinPointer({ pointer, tokens: ['items'] }) } }))
    return { items: items?.length === 1 ? items[0] : items }
  }

  if (node.type === 'tuple') {
    return {
      items: node.items?.map((item, index) => printSchema({ node: item, position: { pointer: joinPointer({ pointer, tokens: ['prefixItems', index] }) } })),
    }
  }

  if ('members' in node && node.members) {
    return {
      members: node.members.map((member, index) =>
        printSchema({ node: member, position: { pointer: joinPointer({ pointer, tokens: toMemberTokens({ node, index }) }) } }),
      ),
    }
  }

  return {}
}

function printSchema({ node, position }: { node: ast.SchemaNode; position: SchemaPosition }): unknown {
  const target = ast.ref.getName(node)
  const { type, kind: _kind, schema: _copy, properties: _properties, items: _items, members: _members, ...own }: Fields = node
  const { primitive } = ast.factory.createSchema({ type: node.type } as ast.SchemaNode)
  const identity = target ? { ref: `#/components/schemas/${escapePointerToken(target)}`, name: target } : { name: position.name ?? undefined, primitive }
  const { optional, nullish } = position.required === undefined ? {} : ast.schema.applyOptionality(node, position.required)
  const { unset, content, ...fields } = omitExpected({ fields: own, expected: { ...identity, pointer: position.pointer, optional, nullish } })
  const pointer = node.pointer ?? position.pointer
  const printed = {
    ...(target ? { ref: `$${target}` } : { type }),
    ...printFields({ fields, pointer }),
    // The spec has this schema under `contentSchema`, so the place of `content` gives no pointer.
    ...(content !== undefined && { content: printValue({ value: content }) }),
    ...printChildren({ node, pointer }),
    ...(unset !== undefined && { unset }),
  }
  const [first, ...others] = Object.values(printed)

  return others.length === 0 ? first : printed
}

function printFields({ fields, pointer }: { fields: Fields; pointer?: string }): Fields {
  const shown = Object.entries(fields).filter(([key, value]) => value !== undefined && !(key === 'kind' && nodeKinds.has(value)))

  return Object.fromEntries(
    shown.map(([key, value]) => [key, printValue({ value, pointer: unplacedKeys.has(key) ? undefined : joinPointer({ pointer, tokens: [key] }) })]),
  )
}

function printValue({ value, pointer }: { value: unknown; pointer?: string }): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      const token = isFields(item) && typeof item.contentType === 'string' ? item.contentType : index
      return printValue({ value: item, pointer: joinPointer({ pointer, tokens: [token] }) })
    })
  }

  if (!isFields(value)) return value
  if (value.kind === ast.node.kinds.schema) return printSchema({ node: value as ast.SchemaNode, position: { pointer } })

  return printFields({ fields: value, pointer: typeof value.pointer === 'string' ? value.pointer : pointer })
}

/**
 * Writes an `InputNode` as YAML for a snapshot. A field is left out when it has the value that follows from its place in the
 * tree, such as the `name` and `pointer` of a property. `unset` lists the fields that should have such a value and have none.
 * `$Pet` is a ref to `Pet`, and `name?` is an optional property.
 *
 * `tree` is a hash of the whole tree as JSON with sorted keys. It includes the fields left out here and the schema each ref embeds.
 * `removed` lists the schemas that an option leaves out.
 */
export function printInput({ input, isShown = () => true, removed = [] }: PrintInputOptions): string {
  const schemas = input.schemas.filter(isShown).map((node) => {
    const name = node.name ?? ''
    return [name, printSchema({ node, position: { name, pointer: `#/components/schemas/${escapePointerToken(name)}` } })]
  })

  return dump(
    {
      tree: hash('sha256', JSON.stringify(toCanonical(input))),
      meta: printValue({ value: input.meta }),
      schemas: Object.fromEntries(schemas),
      ...(removed.length > 0 && { removed }),
      operations: input.operations.filter(isShown).map((node) => printValue({ value: sortKeys(node) })),
    },
    { lineWidth: -1, noRefs: true },
  )
}
