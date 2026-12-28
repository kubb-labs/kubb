import { escapePointerToken, memo } from '@internals/utils'
import type { ast } from '@kubb/kit'
import { Diagnostics } from '@kubb/kit'
import { type DiscriminatorValue, memberValues } from './emit/discriminator/preserve.ts'
import { isHandledFormat } from './emit/schemaShape.ts'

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

type Child = { schema: ast.SchemaNode; path: string }

function toChildren(schemas: ReadonlyArray<ast.SchemaNode> | undefined, toPath: (index: number) => string): Array<Child> {
  return schemas?.map((schema, index) => ({ schema, path: toPath(index) })) ?? []
}

function listObjectChildren({ properties, additionalProperties }: ast.ObjectSchemaNode): Array<Child> {
  const children = properties.map(({ name, schema }) => ({ schema, path: `properties/${escapePointerToken(name)}` }))
  if (!additionalProperties || typeof additionalProperties !== 'object') return children

  return [...children, { schema: additionalProperties, path: 'additionalProperties' }]
}

/**
 * Lists the schemas directly inside `node`, with the path from it to each one in the spec.
 */
function listChildren(node: ast.SchemaNode): Array<Child> {
  if (node.type === 'object') return listObjectChildren(node)
  if (node.type === 'array') return toChildren(node.items, () => 'items')
  if (node.type === 'tuple') return toChildren(node.items, (index) => `prefixItems/${index}`)
  if (node.type === 'not') return toChildren(node.members, () => 'not')
  if (node.type !== 'union' && node.type !== 'intersection') return []

  // shortcut: a member the parser adds, such as the wrapper around `not` with sibling keys, gets an index past the spec's own entries; set pointers in the converters if editors need those exact.
  const keyword = getMembersKeyword(node)
  return toChildren(node.members, (index) => `${keyword}/${index}`)
}

function getMembersKeyword(node: ast.UnionSchemaNode | ast.IntersectionSchemaNode): string {
  if (node.type === 'intersection') return 'allOf'

  return node.strategy === 'any' ? 'anyOf' : 'oneOf'
}

/**
 * Links converted schemas to their place in the spec, and reports what a user should know about them.
 */
class SchemaScanner {
  // Pointers per unsupported format.
  readonly #unsupported = memo.create<string, Set<string>>()

  /**
   * Links one freshly converted schema and its nested schemas to their RFC 6901 pointers
   * (`#/components/schemas/Pet/properties/owner/properties/name`), and reports `KUBB_DEPRECATED` and
   * `KUBB_DUPLICATE_DISCRIMINATOR` against them. Refs are not followed, so the target is handled under its own walk.
   * Reports land in the active build run, are a no-op outside one, and repeats are deduped by the build.
   */
  scan(node: ast.SchemaNode, pointer: string): void {
    node.pointer ??= pointer
    if (node.deprecated) {
      Diagnostics.report({
        code: Diagnostics.code.deprecated,
        severity: 'info',
        message: 'This schema is marked as deprecated.',
        location: { kind: 'schema', pointer },
      })
    }

    if (typeof node.format === 'string' && !isHandledFormat(node.format)) {
      memo(this.#unsupported, node.format, () => new Set()).add(pointer)
    }

    if (node.type === 'union' && node.discriminatorPropertyName) reportDuplicateDiscriminators(node, node.discriminatorPropertyName, pointer)

    for (const { schema, path } of listChildren(node)) this.scan(schema, `${pointer}/${path}`)
  }

  /**
   * Reports `KUBB_UNSUPPORTED_FORMAT` once per format, with the number of schemas that use it. `format` is an open value,
   * so a large spec would otherwise print thousands of warnings that say the same thing.
   */
  report(): void {
    for (const [format, pointers] of this.#unsupported) reportUnsupportedFormat(format, [...pointers])
    this.#unsupported.clear()
  }
}

export function createSchemaScanner(): SchemaScanner {
  return new SchemaScanner()
}
