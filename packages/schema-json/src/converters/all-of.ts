import { defined } from '@internals/utils'
import { ast, mergeAdjacentObjectsLazy } from '@kubb/kit'
import { getDefault, getExternalDocs, isReference, pickExtensions } from '../schema/schema-checks.ts'
import type { ReferenceObject, SchemaObject } from '../schema/schema-object.ts'
import { extractDiscriminatedAllOfMembers, removeInheritedDiscriminator } from '../discriminator/all-of-members.ts'
import { createDiscriminantNode, findEnumMemberOf } from '../discriminator/discriminant.ts'
import { createNode } from '../schema/create-node.ts'
import type { ConvertContext } from '../schema/convert-context.ts'
import { extractExamples, hasSeveralPatterns } from '../schema/schema-shape.ts'
import { annotationKeys, conditionalKeys, parseNarrowed, resolveAlias } from './narrowing.ts'
import { collectSiblingProperties, resolveUnionBranches, resolveUnionSchema } from './sibling-properties.ts'

/**
 * Moves `allOf` members that hold only annotations or `if`/`then`/`else` onto the parent, so they do
 * not become `unknown`. The parent's own values win. The parser reads their `if`/`then`/`else` into `conditionals`.
 */
export function isAnnotationMember(member: unknown): boolean {
  return !!member && typeof member === 'object' && !isReference(member) && Object.keys(member).every((key) => annotationKeys.has(key))
}

function mergeAnnotations(schema: SchemaObject): SchemaObject {
  const members = schema.allOf as Array<SchemaObject | ReferenceObject>
  const annotations = members.filter(isAnnotationMember)
  const rest = members.filter((member) => !isAnnotationMember(member))

  return annotations.length && rest.length ? { ...Object.assign({}, ...annotations), ...schema, allOf: rest } : schema
}

/**
 * Whether a one-member `allOf` adds nothing but annotations, so it parses as that member.
 */
function isSingleMemberAllOf(schema: SchemaObject): boolean {
  return (
    defined(schema.allOf).length === 1 &&
    !schema.properties &&
    !schema.oneOf &&
    !schema.anyOf &&
    !(Array.isArray(schema.required) && schema.required.length) &&
    schema.additionalProperties === undefined &&
    !hasSeveralPatterns(schema)
  )
}

const singleMemberAnnotations = ['title', 'description', 'deprecated', 'readOnly', 'writeOnly', 'pattern', 'format'] as const

/**
 * Converts `{ allOf: [member], ...keywords }`, or returns `undefined` when `allOf` has several members or the
 * parent adds structure. Keywords that narrow a plain string, number or array target merge into it. Otherwise the
 * member parses with the parent's annotations on top, such as `allOf: [$ref]` with a description.
 */
export function convertSingleAllOf({ schema: declared, name, nullable, parse, refs, isLegacy }: ConvertContext): ast.SchemaNode | undefined {
  const schema = mergeAnnotations(declared)
  const [member, ...others] = schema.allOf ?? []
  if (!member || others.length) return undefined

  const hasConditionalMember = declared.allOf?.some(
    (declaredMember) => isAnnotationMember(declaredMember) && Object.keys(declaredMember).some((key) => conditionalKeys.has(key)),
  )
  if (!hasConditionalMember) {
    const { allOf: _allOf, ...keywords } = schema
    const narrowed = parseNarrowed({ member, keywords, name, parse, refs })
    if (narrowed) return narrowed
  }
  if (!isSingleMemberAllOf(schema)) return undefined

  const narrowBase = !isLegacy
  if (
    narrowBase &&
    extractDiscriminatedAllOfMembers({ allOfMembers: [member as SchemaObject | ReferenceObject], name, refs, narrowBase }).discriminantValues.length
  ) {
    return undefined
  }

  const memberNode = parse({ schema: member as SchemaObject, name })
  const { kind: _kind, ...memberNodeProps } = memberNode
  const mergedNullable = nullable || memberNode.nullable || undefined
  const mergedDefault = schema.default === undefined ? memberNode.default : getDefault({ schema, nullable: mergedNullable })

  // The outer annotation wins, and the member's fills the gaps.
  const annotations = Object.fromEntries(
    singleMemberAnnotations.map((key) => [key, schema[key] ?? (memberNode as Partial<Record<(typeof singleMemberAnnotations)[number], unknown>>)[key]]),
  )

  return ast.factory.createSchema({
    ...memberNodeProps,
    ...annotations,
    name,
    nullable: mergedNullable,
    default: mergedDefault,
    examples: extractExamples(schema) ?? memberNode.examples,
    extensions: pickExtensions({ ...memberNode.extensions, ...schema }),
    externalDocs: getExternalDocs(schema.externalDocs) ?? memberNode.externalDocs,
  } as ast.DistributiveOmit<ast.SchemaNode, 'kind'>)
}

/**
 * Whether the parent's own keywords become an intersection member: always beside `properties`, `oneOf` or
 * `anyOf`, and beside several patterns when the parent holds more than its type and annotations, such as `minLength`.
 */
function keepsOwnKeywords(schema: SchemaObject): boolean {
  if (schema.properties || schema.oneOf || schema.anyOf) return true
  if (!hasSeveralPatterns(schema)) return false

  return Object.keys(schema).some((key) => key !== 'allOf' && key !== 'type' && key !== 'nullable' && !annotationKeys.has(key))
}

// In `preserve` mode, each discriminant links the enum `$ref` the child types its property with.
function createAllOfDiscriminants({
  discriminantValues,
  members,
  discriminatorMode,
}: {
  discriminantValues: ReturnType<typeof extractDiscriminatedAllOfMembers>['discriminantValues']
  members: Array<ast.SchemaNode>
  discriminatorMode: ConvertContext['discriminatorMode']
}): Array<ast.SchemaNode> {
  return discriminantValues.map(({ propertyName, values }) => {
    const memberOf = discriminatorMode === 'preserve' ? findEnumMemberOf({ nodes: members, propertyName, values }) : undefined
    return createDiscriminantNode({ propertyName, values, memberOf })
  })
}

/**
 * Creates a required single-property member for each key in `required` that the outer `properties`
 * leave out, taking the property schema from the first `allOf` member that declares it.
 */
function createRequiredKeyMembers({ schema, name, parse, refs }: Pick<ConvertContext, 'schema' | 'name' | 'parse' | 'refs'>): Array<ast.SchemaNode> {
  const outerKeys = new Set(Object.keys(schema.properties ?? {}))
  const missingRequired = (Array.isArray(schema.required) ? schema.required : []).filter((key) => !outerKeys.has(key))
  if (!missingRequired.length) return []

  const resolvedMembers = (schema.allOf as Array<SchemaObject | ReferenceObject>).flatMap((item) => {
    const { target } = resolveAlias({ member: item, refs, report: true })
    return target && !isReference(target) ? (target as SchemaObject) : []
  })

  return missingRequired.flatMap((key) => {
    const prop = resolvedMembers.find((resolved) => resolved.properties?.[key])?.properties?.[key]
    const memberSchema: SchemaObject = { properties: { [key]: prop }, required: [key] }
    return prop ? [parse({ schema: memberSchema, name })] : []
  })
}

/**
 * Parses the keywords `schema` declares next to `allOf` as one anonymous member. The parser reads the
 * conditionals onto the intersection, so the member leaves them out. It parses under `name`, so an
 * enum it declares is named after the schema, such as `SedanTypeEnum`, and not a shared `TypeEnum`.
 * The member itself stays unnamed so `mergeAdjacentObjectsLazy` can merge it with the adjacent synthetic object.
 */
function createOwnKeywordsMember({
  schema,
  name,
  parse,
  siblingProperties,
}: Pick<ConvertContext, 'schema' | 'name' | 'parse'> & { siblingProperties: Record<string, unknown> }): Array<ast.SchemaNode> {
  if (!keepsOwnKeywords(schema)) return []
  const { allOf: _allOf, if: _if, then: _then, else: _else, dependentRequired: _required, dependentSchemas: _schemas, ...ownKeywords } = schema

  return [{ ...parse({ schema: resolveUnionBranches(ownKeywords, siblingProperties), name }), name: undefined }]
}

/**
 * Converts an `allOf` schema into a flattened node or an `IntersectionSchemaNode`.
 */
export function convertAllOf(context: ConvertContext): ast.SchemaNode {
  const { name, nullable, defaultValue, parse, refs, discriminatorMode } = context
  const schema = mergeAnnotations(context.schema)

  const narrowBase = !context.isLegacy
  const { members: discriminatedAllOf, discriminantValues } = extractDiscriminatedAllOfMembers({
    allOfMembers: removeInheritedDiscriminator({ members: schema.allOf as Array<SchemaObject | ReferenceObject>, refs }),
    name,
    refs,
    narrowBase,
  })

  const siblingProperties = collectSiblingProperties(schema.allOf as Array<SchemaObject | ReferenceObject>, refs, schema.properties)
  const allOfMembers = discriminatedAllOf.map((s) => parse({ schema: isReference(s) ? s : resolveUnionSchema(s, siblingProperties), name }))
  const syntheticMembers = [...createRequiredKeyMembers({ schema, name, parse, refs }), ...createOwnKeywordsMember({ schema, name, parse, siblingProperties })]
  const discriminants = createAllOfDiscriminants({ discriminantValues, members: [...allOfMembers, ...syntheticMembers], discriminatorMode })

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: ast.schema.types.intersection,
      members: [...mergeAdjacentObjectsLazy(allOfMembers), ...mergeAdjacentObjectsLazy([...syntheticMembers, ...discriminants])],
    },
  )
}
