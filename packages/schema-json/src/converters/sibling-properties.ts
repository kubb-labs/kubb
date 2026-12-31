import { isReference } from '../schema/schema-checks.ts'
import type { Refs } from '../schema/refs.ts'
import type { ReferenceObject, SchemaObject } from '../schema/schema-object.ts'

/**
 * Collects property schemas from all `allOf` members and outer schema properties,
 * recursively resolving `$ref` pointers.
 */
export function collectSiblingProperties(
  allOfMembers: Array<SchemaObject | ReferenceObject>,
  refs: Refs,
  outerProperties?: Record<string, unknown>,
): Record<string, unknown> {
  // No prototype, so an own `__proto__` property is copied as a key, not as the prototype.
  const properties: Record<string, unknown> = Object.assign(Object.create(null), outerProperties)
  const visited = new Set<string>()

  /** Adds the properties of one member, following its `$ref` and its own `allOf`. */
  function collectFrom(item: SchemaObject | ReferenceObject | undefined): void {
    if (!item) return

    if (isReference(item)) {
      const { $ref, ...siblings } = item
      // The target can be another `$ref`, an alias, which `visited` keeps from looping.
      if (!visited.has($ref)) {
        visited.add($ref)
        collectFrom(refs.resolve<SchemaObject>($ref, { report: false }) ?? undefined)
      }
      // Keywords next to a `$ref` apply too, and win over the target's.
      collectFrom(siblings as SchemaObject)
      return
    }

    if (item.properties) {
      Object.assign(properties, item.properties)
    }

    if (Array.isArray(item.allOf)) {
      for (const member of item.allOf) {
        collectFrom(member as SchemaObject | ReferenceObject)
      }
    }
  }

  for (const item of allOfMembers) {
    collectFrom(item)
  }

  return properties
}

/**
 * Enriches union members that declare `required` properties without declaring corresponding
 * property schemas, populating the missing property definitions from available sibling schemas
 * (or an empty schema falling back to the configured emptySchemaType).
 */
export function resolveUnionMembers(members: Array<unknown>, siblingProperties: Record<string, unknown>): Array<unknown> {
  return members.map((member) => {
    if (!member || typeof member !== 'object' || isReference(member)) {
      return member
    }

    const obj = member as SchemaObject
    if (!Array.isArray(obj.required) || obj.required.length === 0) {
      return member
    }

    const existingProps = (obj.properties ?? {}) as Record<string, unknown>
    const missingKeys = obj.required.filter((key) => !Object.hasOwn(existingProps, key))

    if (missingKeys.length === 0) {
      return member
    }

    const newProperties: Record<string, unknown> = { ...existingProps }
    for (const key of missingKeys) {
      const value = Object.hasOwn(siblingProperties, key) ? siblingProperties[key] : {}
      // defineProperty: a plain assignment of a `__proto__` key would hit the prototype setter.
      Object.defineProperty(newProperties, key, { value, enumerable: true, writable: true, configurable: true })
    }

    return {
      type: obj.type ?? 'object',
      ...obj,
      properties: newProperties,
    }
  })
}

/**
 * Enriches the `oneOf` and `anyOf` branches of a schema with properties from sibling schemas.
 */
export function resolveUnionBranches(schema: SchemaObject, siblingProperties: Record<string, unknown>): SchemaObject {
  const next: SchemaObject = { ...schema }
  if (schema.oneOf) {
    next.oneOf = resolveUnionMembers(schema.oneOf, siblingProperties) as typeof schema.oneOf
  }
  if (schema.anyOf) {
    next.anyOf = resolveUnionMembers(schema.anyOf, siblingProperties) as typeof schema.anyOf
  }
  return next
}

/**
 * Enriches a schema object, and any `oneOf` or `anyOf` branches on it, with properties from sibling schemas.
 */
export function resolveUnionSchema(schema: SchemaObject, siblingProperties: Record<string, unknown>): SchemaObject {
  const [resolved] = resolveUnionMembers([schema], siblingProperties) as [SchemaObject]
  return resolveUnionBranches(resolved, siblingProperties)
}
