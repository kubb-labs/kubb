import { escapePointerToken, memo } from '@internals/utils'
import type { ast } from '@kubb/kit'
import { Diagnostics } from '@kubb/kit'
import { type DiscriminatorValue, memberValues } from './emit/discriminator/preserve.ts'
import { isHandledFormat } from './emit/schemaShape.ts'

/**
 * Links one freshly converted schema and its nested schemas to their RFC 6901 pointers
 * (`#/components/schemas/Pet/properties/owner/properties/name`), and reports the advisory
 * diagnostics (`KUBB_UNSUPPORTED_FORMAT`, `KUBB_DEPRECATED`, `KUBB_DUPLICATE_DISCRIMINATOR`) against them.
 * Refs are not followed, so the resolved schema is handled under its own walk.
 * Reports land in the active build run, are a no-op outside one, and repeats are deduped by the build.
 */
export function scanSchema(node: ast.SchemaNode, pointer = node.pointer): void {
  if (pointer) visit(node, pointer)
}

class FormatTally {
  // Pointers per unsupported format, collected while `groupUnsupportedFormats` runs.
  #pointers: Map<string, Set<string>> | undefined

  group<T>(fn: () => T): T {
    this.#pointers = memo.create()
    try {
      return fn()
    } finally {
      const tally = this.#pointers
      this.#pointers = undefined
      for (const [format, pointers] of tally) reportUnsupportedFormat(format, [...pointers])
    }
  }

  add(format: string, pointer: string): void {
    if (!this.#pointers) return reportUnsupportedFormat(format, [pointer])
    memo(this.#pointers, format, () => new Set()).add(pointer)
  }
}

const formatTally = new FormatTally()

/**
 * Runs `fn` and reports `KUBB_UNSUPPORTED_FORMAT` once per format with the number of schemas that use it,
 * instead of once per schema. `format` is an open value in OpenAPI, so a large spec would otherwise print
 * thousands of warnings that say the same thing. `fn` must be synchronous.
 */
export function groupUnsupportedFormats<T>(fn: () => T): T {
  return formatTally.group(fn)
}

function reportUnsupportedFormat(format: string, pointers: Array<string>): void {
  const count = pointers.length
  Diagnostics.report({
    code: Diagnostics.code.unsupportedFormat,
    severity: 'warning',
    message:
      count === 1
        ? `Kubb does not map the format "${format}" to a specific type, so it falls back to the base type.`
        : `Kubb does not map the format "${format}" to a specific type, so ${count} schemas fall back to the base type.`,
    help: `Use a format Kubb supports, or handle "${format}" with a custom parser or plugin.`,
    location: { kind: 'schema', pointer: pointers[0]! },
  })
}

function reportDeprecated(pointer: string): void {
  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'info',
    message: 'This schema is marked as deprecated.',
    location: { kind: 'schema', pointer },
  })
}

type Child = { node: ast.SchemaNode; pointer: string }

function toChildren(nodes: Array<ast.SchemaNode> | undefined, toPointer: (index: number) => string): Array<Child> {
  return (nodes ?? []).map((node, index) => ({ node, pointer: toPointer(index) }))
}

function getObjectChildren({ properties, additionalProperties }: ast.ObjectSchemaNode, pointer: string): Array<Child> {
  const children = properties.map(({ name, schema }) => ({ node: schema, pointer: `${pointer}/properties/${escapePointerToken(name)}` }))
  if (!additionalProperties || typeof additionalProperties !== 'object') return children

  return [...children, { node: additionalProperties, pointer: `${pointer}/additionalProperties` }]
}

/**
 * Lists the schemas directly under `node`, each with the pointer it has in the spec.
 */
function getChildren(node: ast.SchemaNode, pointer: string): Array<Child> {
  if (node.type === 'object') return getObjectChildren(node, pointer)
  if (node.type === 'array') return toChildren(node.items, () => `${pointer}/items`)
  if (node.type === 'tuple') return toChildren(node.items, (index) => `${pointer}/prefixItems/${index}`)
  if (node.type === 'not') return toChildren(node.members, () => `${pointer}/not`)
  // shortcut: a member the parser adds, such as the wrapper around `not` with sibling keys, gets an index past the spec's own entries; set pointers in the converters if editors need those exact.
  if (node.type === 'intersection') return toChildren(node.members, (index) => `${pointer}/allOf/${index}`)
  if (node.type === 'union') return toChildren(node.members, (index) => `${pointer}/${node.strategy === 'any' ? 'anyOf' : 'oneOf'}/${index}`)

  return []
}

function visit(node: ast.SchemaNode, pointer: string): void {
  node.pointer ??= pointer
  if (node.deprecated) reportDeprecated(pointer)
  if (typeof node.format === 'string' && !isHandledFormat(node.format)) formatTally.add(node.format, pointer)
  if (node.type === 'union' && node.discriminatorPropertyName) reportDuplicateDiscriminators(node, node.discriminatorPropertyName, pointer)

  for (const child of getChildren(node, pointer)) visit(child.node, child.pointer)
}

/**
 * Reports a declared discriminator whose value pins more than one member. The spec cannot tell
 * those members apart, and Zod's `z.discriminatedUnion` throws on the first parse.
 * One diagnostic per union, since the build dedupes by code and pointer.
 */
function reportDuplicateDiscriminators(node: ast.UnionSchemaNode, propertyName: string, pointer: string): void {
  const keyword = node.strategy === 'any' ? 'anyOf' : 'oneOf'
  const membersByValue = memo.create<DiscriminatorValue | null, Array<string>>()

  for (const [index, member] of (node.members ?? []).entries()) {
    const label = memberName(member) ?? `${keyword}/${index}`
    for (const value of memberValues(member, propertyName)) memo(membersByValue, value, () => []).push(label)
  }

  const duplicates = [...membersByValue].filter(([, members]) => members.length > 1)
  if (!duplicates.length) return

  Diagnostics.report({
    code: Diagnostics.code.duplicateDiscriminator,
    severity: 'warning',
    message: duplicates
      .map(([value, members]) => `Discriminator "${propertyName}" value ${JSON.stringify(value)} matches more than one member (${members.join(', ')}).`)
      .join(' '),
    help: `Give each member its own "${propertyName}" value, or drop the discriminator. Zod's z.discriminatedUnion throws on the first parse of this union.`,
    location: { kind: 'schema', pointer },
  })
}

// A member is a `$ref`, or an intersection of the `$ref` and its narrowed discriminant.
function memberName(member: ast.SchemaNode): string | undefined {
  if (member.type === 'ref') return member.name ?? undefined
  if (member.type === 'intersection') return member.members?.map(memberName).find(Boolean)
  return undefined
}
