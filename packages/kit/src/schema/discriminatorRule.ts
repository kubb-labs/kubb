import { ast } from '@kubb/ast'
import { macroDiscriminatorEnum } from '../macros/macroDiscriminatorEnum.ts'
import { enumPropName } from '../utils/names.ts'
import { convertAllOf, convertSingleAllOf, convertUnion } from './converters/composition.ts'
import {
  type DiscriminatorConfig,
  type DiscriminatorRuleOptions,
  getMappingKeys,
  getNamedDiscriminator,
  includeOwnName,
  propertyTypeOf,
  typedKeys,
} from './discriminator.ts'
import { type ConvertContext, matchesNot, matchesRef, type SchemaRule } from './schemaRules.ts'

// An object with a `mapping` allows the values of that mapping for its property.
function narrowToMapping({ schema, name, options, refs, names }: ConvertContext, node: ast.SchemaNode, config: DiscriminatorConfig): ast.SchemaNode {
  const discriminator = getNamedDiscriminator(schema, config)
  if (!discriminator?.mapping || node.type !== 'object') return node

  const { propertyName } = discriminator
  const propertyType = propertyTypeOf({ schema, propertyName, refs })
  const mappingKeys = getMappingKeys({ discriminator, refs, config })
  const keys = config.narrowBase ? includeOwnName({ keys: mappingKeys, propertyName, propertyType, schema, name, names, refs }) : mappingKeys
  const values = typedKeys({ keys, propertyType })
  const enumName = name ? enumPropName(name, propertyName, options.enumSuffix) : undefined

  return ast.macro.apply(node, [macroDiscriminatorEnum({ propertyName, values, enumName })], { depth: 'shallow' })
}

/**
 * Creates the rule for a spec with discriminators: a keyword that tells which member of a `oneOf` or `anyOf` a value is,
 * by the value of one property. Each member then gets its own value of that property.
 *
 * @example The name of a property, as in AsyncAPI
 * ```ts
 * createDiscriminatorRule({
 *   keyword: 'discriminator',
 *   read: (value) => (typeof value === 'string' ? { propertyName: value } : undefined),
 * })
 * ```
 *
 * @experimental It can change in a minor release.
 */
export function createDiscriminatorRule({ keyword, read, mode = 'preserve', narrowBase = true }: DiscriminatorRuleOptions): SchemaRule {
  const config: DiscriminatorConfig = { keyword, read, mode, narrowBase }

  return {
    match(context) {
      if (matchesNot(context) || matchesRef(context)) return false
      const { schema } = context

      return !!(schema.allOf?.length || schema.oneOf?.length || schema.anyOf?.length) || keyword in schema
    },
    convert(context) {
      const { schema } = context
      if (schema.allOf?.length) return convertSingleAllOf(context, config) ?? convertAllOf(context, config)
      if (schema.oneOf?.length || schema.anyOf?.length) return convertUnion(context, config)

      return narrowToMapping(context, context.next(), config)
    },
  }
}
