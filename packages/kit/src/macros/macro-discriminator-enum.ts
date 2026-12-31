import { ast } from '@kubb/ast'
import { defineMacro } from './define-macro.ts'

export type MacroDiscriminatorEnumProps = {
  propertyName: string
  values: Array<string | number | boolean>
  enumName?: string | undefined
  /** The referenced enum the values belong to. See `EnumSchemaNode.memberOf`. */
  memberOf?: ast.RefSchemaNode | undefined
}

/**
 * Picks the enum primitive from the type of the first value.
 *
 * @example
 * ```ts
 * enumPrimitive([1, 2]) // 'number'
 * ```
 */
export function enumPrimitive(values: MacroDiscriminatorEnumProps['values']): 'string' | 'number' | 'boolean' {
  return typeof values[0] === 'number' ? 'number' : typeof values[0] === 'boolean' ? 'boolean' : 'string'
}

/**
 * Builds a macro that replaces a discriminator property's schema with an enum of the given
 * values. The enum is a string, number or boolean enum, following the first value. Object schemas
 * that lack the property are returned unchanged.
 *
 * @example
 * ```ts
 * const macro = macroDiscriminatorEnum({ propertyName: 'type', values: ['dog', 'cat'] })
 * const next = ast.macro.apply(objectSchema, [macro], { depth: 'shallow' })
 * ```
 */
export function macroDiscriminatorEnum({ propertyName, values, enumName, memberOf }: MacroDiscriminatorEnumProps): ast.Macro {
  return defineMacro({
    name: 'discriminator-enum',
    schema(node) {
      const objectNode = ast.schema.narrow(node, 'object')
      if (!objectNode?.properties?.length) return undefined
      if (!objectNode.properties.some((prop) => prop.name === propertyName)) return undefined

      return ast.factory.createSchema({
        ...objectNode,
        properties: objectNode.properties.map((prop) => {
          if (prop.name !== propertyName) return prop

          return ast.factory.createProperty({
            ...prop,
            schema: ast.factory.createSchema({
              type: 'enum',
              primitive: enumPrimitive(values),
              enumValues: values,
              name: enumName,
              memberOf,
              readOnly: prop.schema.readOnly,
              writeOnly: prop.schema.writeOnly,
            }),
          })
        }),
      })
    },
  })
}
