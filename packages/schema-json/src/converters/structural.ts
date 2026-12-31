import { defined } from '@internals/utils'
import { ast, childName, enumPropName, macroDiscriminatorEnum, macroEnumName } from '@kubb/kit'
import { isDiscriminator, isNullable } from '../schema/schema-checks.ts'
import { getMappingKeys, includeOwnName } from '../discriminator/mapping.ts'
import { propertyTypeOf, typedKeys } from '../discriminator/property.ts'
import type { SchemaObject } from '../schema/schema-object.ts'
import { createNode } from '../context/create-node.ts'
import type { ConvertContext } from '../context/convert-context.ts'
import { acceptAnyValue } from './not.ts'
import { isSchema, toSubschema } from '../schema/subschemas.ts'

function getContains(schema: SchemaObject, parse: ConvertContext['parse']): Pick<ast.ArraySchemaNode, 'contains'> {
  const { minContains, maxContains } = schema
  const contains: unknown = schema.contains
  if (!isSchema(contains)) return {}
  return {
    contains: {
      schema: acceptAnyValue(parse({ schema: contains })),
      ...(typeof minContains === 'number' && { min: minContains }),
      ...(typeof maxContains === 'number' && { max: maxContains }),
    },
  }
}

/**
 * Resolves a `true` or empty-object map schema (`additionalProperties`/`patternProperties`) to
 * `options.unknownType`, otherwise parses it as a regular schema.
 */
function resolveMapSchema(mapSchema: unknown, { options, parse }: Pick<ConvertContext, 'options' | 'parse'>): ast.SchemaNode {
  if (mapSchema === false) return ast.factory.createSchema({ type: 'never' })
  if (!isSchema(mapSchema) || Object.keys(mapSchema).length === 0) {
    return ast.factory.createSchema({ type: options.unknownType })
  }
  return parse({ schema: mapSchema })
}

const typedKeywords = ['type', '$ref', 'allOf', 'anyOf', 'oneOf', 'not', 'const', 'enum'] as const

/**
 * Object keys are always strings, so a `true` or typeless `propertyNames` schema describes a string key.
 */
function resolvePropertyNames(propertyNames: unknown, context: Pick<ConvertContext, 'options' | 'parse'>): ast.SchemaNode {
  if (propertyNames === true) return context.parse({ schema: { type: 'string' } })
  if (typeof propertyNames === 'object' && propertyNames !== null && !typedKeywords.some((keyword) => keyword in propertyNames)) {
    const stringSchema: SchemaObject = { ...propertyNames, type: 'string' }
    return context.parse({ schema: stringSchema })
  }
  return resolveMapSchema(propertyNames, context)
}

/**
 * Names the inline enums on a property's schema, and on each item when the property is a tuple, from
 * the parent and property name. Wraps `macroEnumName` at the property construction site.
 */
function nameEnums(node: ast.SchemaNode, options: { parentName: string | undefined; propName: string; enumSuffix: string }): ast.SchemaNode {
  // `macroEnumName` renames only an enum node, and depth 'shallow' reaches no child schema, so only an enum or a tuple's items can change.
  if (node.type !== ast.schema.types.enum && node.type !== ast.schema.types.tuple) return node

  const macro = macroEnumName(options)
  const named = ast.macro.apply(node, [macro], { depth: 'shallow' })
  const tupleNode = ast.schema.narrow(named, 'tuple')
  if (tupleNode?.items) {
    const namedItems = tupleNode.items.map((item) => ast.macro.apply(item, [macro], { depth: 'shallow' }))
    if (namedItems.some((item, i) => item !== defined(tupleNode.items)[i])) {
      return { ...tupleNode, items: namedItems }
    }
  }
  return named
}

/**
 * Converts an object-like schema into an `ObjectSchemaNode`.
 */
export function convertObject({ schema, name, nullable, defaultValue, options, parse, refs, definitions, isLegacy }: ConvertContext): ast.SchemaNode {
  const requiredNames = Array.isArray(schema.required) ? new Set(schema.required) : undefined
  const properties: Array<ast.PropertyNode> = schema.properties
    ? Object.entries(schema.properties).map(([propName, propSchema]) => {
        const required = requiredNames ? requiredNames.has(propName) : !!schema.required
        const resolvedPropSchema = toSubschema(propSchema)
        const propNullable = isSchema(resolvedPropSchema) && isNullable(resolvedPropSchema)

        const resolvedChildName = childName(name, propName)
        const propNode = parse({ schema: resolvedPropSchema, name: resolvedChildName })
        const schemaNode = nameEnums(propNode, { parentName: name, propName, enumSuffix: options.enumSuffix })

        return ast.factory.createProperty({
          name: propName,
          schema: {
            ...schemaNode,
            nullable: schemaNode.type === 'null' ? undefined : propNullable || schemaNode.nullable || undefined,
          },
          required,
        })
      })
    : []

  const additionalProperties = schema.additionalProperties ?? schema.unevaluatedProperties
  const additionalPropertiesNode = (() => {
    if (additionalProperties === true) return true
    if (additionalProperties) return resolveMapSchema(additionalProperties, { options, parse })
    return additionalProperties
  })()

  const rawPatternProperties = 'patternProperties' in schema ? schema.patternProperties : undefined

  const patternProperties = rawPatternProperties
    ? Object.fromEntries(Object.entries(rawPatternProperties).map(([pattern, patternSchema]) => [pattern, resolveMapSchema(patternSchema, { options, parse })]))
    : undefined
  const propertyNames =
    'propertyNames' in schema && schema.propertyNames !== undefined ? resolvePropertyNames(schema.propertyNames, { options, parse }) : undefined

  const objectNode: ast.SchemaNode = createNode(
    { schema, name, nullable, defaultValue },
    {
      type: 'object',
      primitive: 'object',
      properties,
      additionalProperties: additionalPropertiesNode,
      patternProperties,
      propertyNames,
      min: schema.minProperties,
      max: schema.maxProperties,
    },
  )

  if (isDiscriminator(schema) && schema.discriminator.mapping) {
    const discPropName = schema.discriminator.propertyName
    const propertyType = propertyTypeOf({ schema, propertyName: discPropName, refs })
    const mappingKeys = getMappingKeys({ discriminator: schema.discriminator, refs })
    const keys = isLegacy ? mappingKeys : includeOwnName({ keys: mappingKeys, propertyType, schema, name, definitions })
    const values = typedKeys({ keys, propertyType })
    const enumName = name ? enumPropName(name, discPropName, options.enumSuffix) : undefined
    return ast.macro.apply(objectNode, [macroDiscriminatorEnum({ propertyName: discPropName, values, enumName })], { depth: 'shallow' })
  }

  return objectNode
}

/**
 * Converts an OAS 3.1 `prefixItems` tuple into a `TupleSchemaNode`.
 */
export function convertTuple({ schema, name, nullable, defaultValue, options, parse }: ConvertContext): ast.SchemaNode {
  const prefixItems = schema.prefixItems ?? []
  // A `maxItems` no larger than the `prefixItems` count closes the tuple, like `items: false`.
  const isClosed = schema.maxItems !== undefined && schema.maxItems <= prefixItems.length
  const tupleItems = (isClosed ? prefixItems.slice(0, schema.maxItems) : prefixItems).map((item) => parse({ schema: item }))
  const tail = isClosed ? false : (schema.items ?? schema.unevaluatedItems)
  // items: false closes the tuple; absent/true widens the tail to unknownType.
  const rest = tail === false ? undefined : !tail || tail === true ? ast.factory.createSchema({ type: options.unknownType }) : parse({ schema: tail })

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: 'tuple',
      primitive: 'array',
      items: tupleItems,
      rest,
      min: schema.minItems,
      max: schema.maxItems,
      ...getContains(schema, parse),
    },
  )
}

/**
 * Converts a `type: 'array'` schema into an `ArraySchemaNode`.
 */
export function convertArray({ schema, name, nullable, defaultValue, options, parse }: ConvertContext): ast.SchemaNode {
  const rawItems = schema.items === undefined ? undefined : toSubschema(schema.items)
  const hasEnum = isSchema(rawItems) && 'enum' in rawItems && Array.isArray(rawItems.enum) && rawItems.enum.length > 0
  const itemName = hasEnum && name ? enumPropName(undefined, name, options.enumSuffix) : name
  const items = rawItems ? [parse({ schema: rawItems, name: itemName })] : []

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: 'array',
      primitive: 'array',
      items,
      min: schema.minItems,
      max: schema.maxItems,
      unique: schema.uniqueItems ?? undefined,
      ...getContains(schema, parse),
    },
  )
}
