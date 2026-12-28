import { ast, macroDedupeUnion } from '@kubb/kit'
import { isDiscriminator, isReference } from '../../oas.ts'
import type { SchemaObject } from '../../types.ts'
import { getDefaultMappingRef, narrowUnionMembers, propertyTypeOf } from '../discriminator/preserve.ts'
import { createNode } from '../node.ts'
import type { ConvertContext } from '../parseSchema.ts'
import { convertAnnotatedEnum } from './annotatedEnum.ts'
import { resolveUnionMembers } from './siblingProperties.ts'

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
 * Converts a `oneOf` / `anyOf` schema into a `UnionSchemaNode`.
 */
export function convertUnion(context: ConvertContext): ast.SchemaNode {
  if (context.schema.enum?.length) {
    const { enum: values, ...union } = context.schema
    // A sibling `enum` restricts the union too.
    const enumSchema: SchemaObject = { type: union.type, enum: values }
    const members = [convertUnion({ ...context, schema: union }), context.parse({ schema: enumSchema })]
    return createNode(context, { type: ast.schema.types.intersection, members })
  }
  const annotatedEnum = convertAnnotatedEnum(context)
  if (annotatedEnum) return annotatedEnum
  const { schema, name, nullable, defaultValue, parse, refs } = context
  const ctx = { schema, name, nullable, defaultValue }
  const discriminator = isDiscriminator(schema) ? schema.discriminator : undefined
  const declaredMembers = [...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]
  // From 3.2 `propertyName` is optional, and a discriminator with only `defaultMapping` still adds that member.
  const defaultRef = getDefaultMappingRef(typeof schema.discriminator === 'object' ? schema.discriminator : undefined)
  const allMembers =
    defaultRef && !declaredMembers.some((member) => isReference(member) && member.$ref === defaultRef)
      ? [...declaredMembers, { $ref: defaultRef }]
      : declaredMembers
  const unionMembers = resolveUnionMembers(inheritScalarType(allMembers, context), schema.properties ?? {})
  const strategy: 'one' | 'any' = schema.oneOf ? 'one' : 'any'
  const explicitDiscriminatorPropertyName = discriminator?.propertyName
  const { oneOf: _o, anyOf: _a, discriminator: _d, ...memberBaseSchema } = schema
  const sharedPropertiesNode = schema.properties ? parse({ schema: memberBaseSchema as SchemaObject, name }) : undefined
  const missingRequired = (Array.isArray(schema.required) ? schema.required : []).filter((key) => !Object.hasOwn(schema.properties ?? {}, key))

  if (sharedPropertiesNode || discriminator || missingRequired.length) {
    const members = narrowUnionMembers({
      unionMembers,
      discriminator,
      discriminatorMode: context.discriminatorMode,
      sharedPropertiesNode,
      parentType: discriminator && propertyTypeOf({ schema, propertyName: discriminator.propertyName, refs }),
      parse,
      name,
      refs,
    })
    const unionNode = createNode(ctx, {
      type: ast.schema.types.union,
      strategy,
      members,
      discriminatorPropertyName: explicitDiscriminatorPropertyName ?? ast.schema.inferDiscriminator(members),
    })

    const requiredProperties = missingRequired.map((name) =>
      ast.factory.createProperty({ name, required: true, schema: ast.factory.createSchema({ type: ast.schema.types.unknown }) }),
    )
    const siblings = sharedPropertiesNode ? [sharedPropertiesNode] : []
    if (requiredProperties.length) {
      siblings.push(ast.factory.createSchema({ type: ast.schema.types.object, properties: requiredProperties }))
    }

    if (!siblings.length) {
      return unionNode
    }

    return createNode(ctx, { type: ast.schema.types.intersection, members: [unionNode, ...siblings] })
  }

  const members = unionMembers.map((s) => parse({ schema: s as SchemaObject, name }))
  const unionNode = createNode(ctx, {
    type: ast.schema.types.union,
    strategy,
    members,
    discriminatorPropertyName: explicitDiscriminatorPropertyName ?? ast.schema.inferDiscriminator(members),
  })

  return ast.macro.apply(unionNode, [macroDedupeUnion], { depth: 'shallow' })
}

/**
 * Converts an OAS 3.1 multi-type array (e.g. `type: ['string', 'number']`) into a `UnionSchemaNode`.
 * Only called once the multi-type rule's `match` has confirmed more than one non-`null` type
 * remains; a single remaining type (e.g. `['string', 'null']`) is handled as that type instead,
 * with nullability already folded in.
 */
export function convertMultiType({ schema, name, nullable, defaultValue, parse }: ConvertContext): ast.SchemaNode {
  const types = schema.type as Array<string>
  const nonNullTypes = types.filter((t) => t !== 'null')

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: ast.schema.types.union,
      members: nonNullTypes.map((t) => {
        // The union node keeps the `x-*` keys, so members do not repeat them.
        const raw = { ...Object.fromEntries(Object.entries(schema).filter(([key]) => !key.startsWith('x-'))), type: t }
        const memberSchema = raw as SchemaObject
        return parse({ schema: memberSchema, name })
      }),
    },
  )
}
