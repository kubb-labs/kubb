import { pascalCase } from '@kubb/core'

/**
 * Builds a PascalCase child schema name by joining a parent name and property name.
 * Returns `undefined` when there is no parent to nest under.
 *
 * @example Nested under a parent
 * `childName('Order', 'shipping_address') // 'OrderShippingAddress'`
 *
 * @example No parent
 * `childName(undefined, 'params') // undefined`
 */
export function childName(parentName: string | undefined, propName: string): string | undefined {
  // Passing the parent as `prefix` lets a repeated lookup skip building the joined string.
  return parentName ? pascalCase(propName, { prefix: parentName }) : undefined
}

/**
 * Builds a PascalCase enum name from the parent name, property name, and a suffix, skipping any
 * empty parts.
 *
 * @example
 * `enumPropName('Order', 'status', 'enum') // 'OrderStatusEnum'`
 */
export function enumPropName(parentName: string | undefined, propName: string, enumSuffix: string): string {
  return pascalCase([parentName, propName, enumSuffix].filter(Boolean).join(' '))
}
