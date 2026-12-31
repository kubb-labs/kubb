import { ast, macroDedupeUnion } from '@kubb/kit'
import { isDiscriminator, isReference } from '../schema/schema-checks.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { getDefaultMappingRef } from '../discriminator/mapping.ts'
import { propertyTypeOf } from '../discriminator/property.ts'
import { narrowUnionMembers } from '../discriminator/union-members.ts'
import { createNode } from '../context/create-node.ts'
import type { ConvertContext } from '../context/convert-context.ts'
import { convertAnnotatedEnum } from './annotated-enum.ts'
import { resolveUnionMembers } from './sibling-properties.ts'
import { toSubschema } from '../schema/subschemas.ts'

const scalarTypes = new Set(['string', 'number', 'integer', 'boolean'])

/**
 * Copies a scalar parent `type` and `format` onto inline members without a `type`. JSON Schema applies
 * sibling keywords to every member, so `type: 'integer', anyOf: [{ minimum: 10 }]` keeps each member an integer.
 */
function inheritScalarType(members: Array<unknown>, { schema, type }: Pick<ConvertContext, 'schema' | 'type'>): Array<unknown> {
  if (!type || !scalarTypes.has(type)) return members
  // `type` holds only the first entry of a multi-type array, so it does not apply to every member.
  if (Array.isArray(schema.type) && schema.type.filter((t) => t !== 'null').length > 1) return members

  return members.map((member) => {
    if (!member || typeof member !== 'object' || isReference(member) || (member as SchemaObject).type !== undefined) return member
    const obj = member as SchemaObject

    return { type, ...(schema.format !== undefined && obj.format === undefined && { format: schema.format }), ...obj }
  })
}

/**
 * Lists the `oneOf` and `anyOf` members as they apply under their parent: with the parent's scalar type, and with the
 * property schemas their own `required` keys refer to. From 3.2 a discriminator can add its `defaultMapping` member.
 */
function getUnionMembers({ schema, type, refs }: Pick<ConvertContext, 'schema' | 'type' | 'refs'>): Array<unknown> {
  const members = [...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]
  const defaultRef = getDefaultMappingRef({ discriminator: typeof schema.discriminator === 'object' ? schema.discriminator : undefined, refs })
  if (defaultRef && !members.some((member) => isReference(member) && member.$ref === defaultRef)) {
    members.push({ $ref: defaultRef })
  }

  return resolveUnionMembers(inheritScalarType(members, { schema, type }), schema.properties ?? {})
}

/** Parses the keywords next to `oneOf`/`anyOf` as one node when they declare properties. */
function parseSharedProperties({ schema, name, parse }: Pick<ConvertContext, 'schema' | 'name' | 'parse'>): ast.SchemaNode | undefined {
  if (!schema.properties) return undefined
  const { oneOf: _oneOf, anyOf: _anyOf, discriminator: _discriminator, ...shared } = schema

  return parse({ schema: shared, name })
}

/** Creates an object that requires the `required` keys next to `oneOf`/`anyOf` that no property declares. */
function createRequiredKeys(schema: SchemaObject): ast.SchemaNode | undefined {
  const keys = (Array.isArray(schema.required) ? schema.required : []).filter((key) => !Object.hasOwn(schema.properties ?? {}, key))
  if (!keys.length) return undefined

  return ast.factory.createSchema({
    type: ast.schema.types.object,
    properties: keys.map((name) => ast.factory.createProperty({ name, required: true, schema: ast.factory.createSchema({ type: ast.schema.types.unknown }) })),
  })
}

/** Converts a union with a sibling `enum`, which restricts the union too, into an intersection of both. */
function convertUnionWithEnum(context: ConvertContext): ast.SchemaNode {
  const { enum: values = [], ...union } = context.schema
  const enumSchema: SchemaObject = { type: union.type, enum: values }
  const members = [convertUnion({ ...context, schema: union }), context.parse({ schema: enumSchema })]

  return createNode(context, { type: ast.schema.types.intersection, members })
}

/**
 * Converts a `oneOf` / `anyOf` schema into a `UnionSchemaNode`, intersected with the properties and
 * `required` keys next to it.
 */
export function convertUnion(context: ConvertContext): ast.SchemaNode {
  const { schema, name, parse, refs, discriminatorMode } = context
  if (schema.enum?.length) return convertUnionWithEnum(context)
  const annotatedEnum = convertAnnotatedEnum(context)
  if (annotatedEnum) return annotatedEnum

  const discriminator = isDiscriminator(schema) ? schema.discriminator : undefined
  const unionMembers = getUnionMembers(context)
  const sharedPropertiesNode = parseSharedProperties(context)
  const members = discriminator
    ? narrowUnionMembers({
        unionMembers,
        discriminator,
        discriminatorMode,
        sharedPropertiesNode,
        parentType: propertyTypeOf({ schema, propertyName: discriminator.propertyName, refs }),
        parse,
        name,
        refs,
      })
    : unionMembers.map((member) => parse({ schema: toSubschema(member), name }))

  const unionNode = createNode(context, {
    type: ast.schema.types.union,
    strategy: schema.oneOf ? 'one' : 'any',
    members,
    discriminatorPropertyName: discriminator?.propertyName ?? ast.schema.inferDiscriminator(members),
  })
  const siblings = [sharedPropertiesNode, createRequiredKeys(schema)].filter((node) => node !== undefined)
  if (siblings.length) return createNode(context, { type: ast.schema.types.intersection, members: [unionNode, ...siblings] })
  if (discriminator) return unionNode

  return ast.macro.apply(unionNode, [macroDedupeUnion], { depth: 'shallow' })
}

/**
 * Converts an OAS 3.1 multi-type array (e.g. `type: ['string', 'number']`) into a `UnionSchemaNode`.
 * Only called once the multi-type rule's `match` has confirmed more than one non-`null` type
 * remains; a single remaining type (e.g. `['string', 'null']`) is handled as that type instead,
 * with nullability already folded in.
 */
export function convertMultiType({ schema, name, nullable, defaultValue, parse }: ConvertContext): ast.SchemaNode {
  const types = Array.isArray(schema.type) ? schema.type : []
  const nonNullTypes = types.filter((t) => t !== 'null')

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: ast.schema.types.union,
      members: nonNullTypes.map((t) => {
        // The union node keeps the `x-*` keys, so members do not repeat them.
        const raw = { ...Object.fromEntries(Object.entries(schema).filter(([key]) => !key.startsWith('x-'))), type: t }
        const memberSchema: SchemaObject = raw
        return parse({ schema: memberSchema, name })
      }),
    },
  )
}
