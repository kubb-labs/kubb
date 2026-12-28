import { ast, enumPrimitive, macroDiscriminatorEnum } from '@kubb/kit'
import { isDiscriminator, isNamedSchema, isReference } from './schema.ts'
import type { Refs } from './refs.ts'
import type { DiscriminatorMode, DiscriminatorObject, ReferenceObject, SchemaObject } from './types.ts'
import type { ParseFn } from './parseSchema.ts'

export type DiscriminatorValue = string | number | boolean

/**
 * Turns string mapping keys into the discriminator property's type when they parse cleanly.
 */
export function typedKeys({ keys, propertyType }: { keys: Array<string>; propertyType: unknown }): Array<DiscriminatorValue> {
  return keys.map((key) => {
    if (propertyType === 'integer' || propertyType === 'number') {
      const value = Number(key)
      return key.trim() !== '' && Number.isFinite(value) ? value : key
    }
    if (propertyType === 'boolean') {
      const lower = key.toLowerCase()
      return lower === 'true' ? true : lower === 'false' ? false : key
    }
    return key
  })
}

function declaresValues(property: unknown): boolean {
  return !!property && typeof property === 'object' && ('enum' in property || 'const' in property)
}

/**
 * Adds the schema's own name to the mapping keys when it is a named component whose discriminator
 * property is a string or has no declared type and no `enum` or `const`, since a base without a child is valid on its own.
 * The caller skips documents upgraded from Swagger 2.0 or OpenAPI 3.0.
 */
export function includeOwnName({
  keys,
  propertyType,
  schema,
  name,
  definitions,
}: {
  keys: Array<string>
  propertyType: unknown
  schema: SchemaObject
  name: string | null | undefined
  definitions: Record<string, unknown> | undefined
}): Array<string> {
  if (!name || keys.includes(name) || !isNamedSchema({ definitions, name, schema })) return keys
  if (propertyType !== undefined && propertyType !== 'string') return keys
  if (declaresValues(schema.properties?.[schema.discriminator?.propertyName as string])) return keys

  return [...keys, name]
}

/**
 * Reads the discriminator property type from the parent, then from the child when the parent declares none.
 */
function discriminantTypeOf({ deref, propertyName, childRef, refs }: { deref: SchemaObject; propertyName: string; childRef: string; refs: Refs }): unknown {
  return propertyTypeOf({ schema: deref, propertyName, refs }) ?? propertyTypeOf({ schema: { $ref: childRef }, propertyName, refs })
}

/**
 * Reads the values a plain discriminated parent maps to `childRef`, or `undefined` when none map to it.
 */
function ownDiscriminantValues({
  deref,
  discriminator,
  childRef,
  refs,
}: {
  deref: SchemaObject
  discriminator: DiscriminatorObject
  childRef: string
  refs: Refs
}): { propertyName: string; values: Array<DiscriminatorValue> } | undefined {
  const own = Object.entries(discriminator.mapping ?? {}).filter(([, value]) => toMappingRef({ value, refs }) === childRef)
  const keys = getMappingKeys({ discriminator: { propertyName: discriminator.propertyName, mapping: Object.fromEntries(own) }, refs })
  if (!keys.length) return undefined

  const { propertyName } = discriminator
  const propertyType = discriminantTypeOf({ deref, propertyName, childRef, refs })

  return { propertyName, values: typedKeys({ keys: [...new Set(keys)], propertyType }) }
}

/**
 * Pairs the values a child maps to with the property type, read from the parent and then from the child.
 */
function mappedDiscriminantValues({
  deref,
  discriminator,
  childRef,
  values,
  refs,
}: {
  deref: SchemaObject
  discriminator: DiscriminatorObject
  childRef: string
  values: Array<string>
  refs: Refs
}): { propertyName: string; values: Array<DiscriminatorValue> } {
  const { propertyName } = discriminator
  const propertyType = discriminantTypeOf({ deref, propertyName, childRef, refs })

  return { propertyName, values: typedKeys({ keys: values, propertyType }) }
}

/**
 * Whether a `oneOf`/`anyOf` parent is replaced by the child's discriminant: when the child matched, or the union lists the child.
 */
function isReplacedParent({
  parentUnion,
  childRef,
  matched,
}: {
  parentUnion: ReadonlyArray<unknown> | undefined
  childRef: string
  matched: boolean
}): boolean {
  if (!parentUnion) return false

  return matched || parentUnion.some((member) => isReference(member) && member.$ref === childRef)
}

/**
 * Follows one `$ref`, and returns any other value as is. It does not report a missing target, which is no error in a lookup.
 */
function lookUp(value: unknown, refs: Refs): SchemaObject | null | undefined {
  return isReference(value) ? refs.resolve<SchemaObject>(value.$ref, { report: false }) : (value as SchemaObject | undefined)
}

/**
 * Reads the declared `type` of `propertyName` on a schema, following `$ref`s and `allOf` members.
 * A nullable array such as `['integer', 'null']` reads as its one non-null type.
 */
export function propertyTypeOf({
  schema,
  propertyName,
  refs,
  seen = new Set<string>(),
}: {
  schema: SchemaObject | ReferenceObject | undefined
  propertyName: string
  refs: Refs
  seen?: Set<string>
}): unknown {
  if (schema && isReference(schema)) {
    if (seen.has(schema.$ref)) return undefined
    seen.add(schema.$ref)
  }

  const resolved = lookUp(schema, refs)
  const type =
    lookUp(resolved?.properties?.[propertyName], refs)?.type ??
    resolved?.allOf?.map((member) => propertyTypeOf({ schema: member as SchemaObject | ReferenceObject, propertyName, refs, seen })).find(Boolean)
  const nonNull = Array.isArray(type) ? type.filter((t) => t !== 'null') : []

  return nonNull.length === 1 ? nonNull[0] : type
}

/**
 * Creates a single-property object schema used as a discriminator literal.
 *
 * @example
 * ```ts
 * createDiscriminantNode({ propertyName: 'type', values: ['dog'] })
 * // -> { type: 'object', properties: [{ name: 'type', required: true, schema: enum('dog') }] }
 * ```
 */
export function createDiscriminantNode({
  propertyName,
  values,
  memberOf,
}: {
  propertyName: string
  values: Array<DiscriminatorValue>
  memberOf?: ast.RefSchemaNode
}): ast.SchemaNode {
  return ast.factory.createSchema({
    type: 'object',
    primitive: 'object',
    properties: [
      ast.factory.createProperty({
        name: propertyName,
        schema: ast.factory.createSchema({
          type: 'enum',
          primitive: enumPrimitive(values),
          enumValues: values,
          memberOf,
        }),
        required: true,
      }),
    ],
  })
}

// OpenAPI allows a bare schema name, such as `Dog`, as a mapping value.
function toMappingRef({ value, refs }: { value: string; refs: Refs }): string {
  return value.includes('/') ? value : `${refs.schemaPrefix}${value}`
}

/**
 * Returns the `$ref` of an OpenAPI 3.2 `defaultMapping`, written as a schema name or a `$ref`; `undefined` when none.
 */
export function getDefaultMappingRef({ discriminator, refs }: { discriminator: DiscriminatorObject | undefined; refs: Refs }): string | undefined {
  const value = discriminator?.defaultMapping
  if (!value) return undefined

  return toMappingRef({ value, refs })
}

/**
 * Returns every discriminator key whose mapping value matches `ref`, in mapping order.
 * A bare schema name in the mapping matches the ref of the schema with that name.
 *
 * A mapping may point several keys at the same schema, in which case the member has to be
 * narrowed to all of them — keeping only the first would drop the rest from the union.
 *
 * @example
 * ```ts
 * findDiscriminators({ mapping: { dog: '#/components/schemas/Dog', hound: '#/components/schemas/Dog' }, ref: '#/components/schemas/Dog', refs }) // ['dog', 'hound']
 * ```
 */
export function findDiscriminators({
  mapping,
  ref,
  refs,
}: {
  mapping: Record<string, string> | undefined
  ref: string | undefined
  refs: Refs
}): Array<string> {
  if (!mapping || !ref) return []
  return Object.entries(mapping)
    .filter(([, value]) => toMappingRef({ value, refs }) === ref)
    .map(([key]) => key)
}

/**
 * Finds the discriminator a schema declares itself or through an inline `allOf` member.
 */
function getDiscriminator(schema: SchemaObject): DiscriminatorObject | undefined {
  return (isDiscriminator(schema) ? schema : (schema.allOf as Array<SchemaObject> | undefined)?.find(isDiscriminator))?.discriminator
}

/**
 * Lists the mapping keys of a discriminator plus the keys of the nested discriminators its mapped
 * schemas declare on the same property, so a root `$type` accepts values from every level.
 */
export function getMappingKeys({
  discriminator: { propertyName, mapping },
  refs,
  seen = new Set<string>(),
}: {
  discriminator: DiscriminatorObject
  refs: Refs
  seen?: Set<string>
}): Array<string> {
  return Object.entries(mapping ?? {}).flatMap(([key, value]) => {
    const target = toMappingRef({ value, refs })
    if (seen.has(target)) return [key]
    seen.add(target)

    const resolved = refs.resolve<SchemaObject>(target, { report: false })
    const nested = resolved && getDiscriminator(resolved)

    return nested?.propertyName === propertyName ? [key, ...getMappingKeys({ discriminator: nested, refs, seen })] : [key]
  })
}

/**
 * Drops the discriminator from an inline `allOf` member when a `$ref` sibling already declares one on
 * the same property. That mapping names the schema's own children, and keeping it pins the property
 * to those keys next to the parent's, which leaves `never`.
 */
export function removeInheritedDiscriminator({
  members,
  refs,
}: {
  members: Array<SchemaObject | ReferenceObject>
  refs: Refs
}): Array<SchemaObject | ReferenceObject> {
  const inherited = new Set(
    members.flatMap((member) => {
      const parent = isReference(member) ? refs.resolve<SchemaObject>(member.$ref, { report: false }) : null
      return (parent && getDiscriminator(parent)?.propertyName) || []
    }),
  )

  return members.map((member) => {
    if (isReference(member) || !isDiscriminator(member) || member.oneOf || member.anyOf) return member
    if (!inherited.has(member.discriminator.propertyName)) return member
    const { discriminator: _discriminator, ...rest } = member

    return rest
  })
}

/**
 * Whether a member can carry the discriminator property. A discriminator is only a hint, so an array
 * or primitive member keeps its own type instead of an intersection no value can satisfy.
 */
function isObjectLike(member: unknown, refs: Refs): boolean {
  const type = lookUp(member, refs)?.type
  if (type === undefined) return true

  return Array.isArray(type) ? type.includes('object') : type === 'object'
}

/**
 * Returns the values a parsed union member allows for the discriminator property. A nested
 * `oneOf`/`anyOf` allows the values of any of its alternatives.
 */
export function memberValues(node: ast.SchemaNode, propertyName: string, seen = new Set<ast.SchemaNode>()): Array<DiscriminatorValue | null> {
  if (seen.has(node)) return []
  seen.add(node)
  const target = node.type === 'ref' && node.schema ? node.schema : node
  if (target.type === 'union') {
    const values = (target.members ?? []).filter((member) => member.type !== 'null').map((member) => memberValues(member, propertyName, seen))
    // An alternative that pins nothing allows any value, so the union pins nothing either.
    return values.some((alternative) => alternative.length === 0) ? [] : [...new Set(values.flat())]
  }

  return intersect(ast.schema.findProperties({ node, propertyName }).map((property) => [...ast.schema.getLiterals(property.schema)]))
}

// The enum `$ref` a property is typed with, also through a nullable `anyOf` or an `allOf` wrapper.
function toEnumRef(node: ast.SchemaNode): ast.RefSchemaNode | undefined {
  if (node.type === 'ref') return node.ref && node.schema?.type === 'enum' ? node : undefined
  if (node.type === 'intersection') return node.members?.map(toEnumRef).find(Boolean)
  const nonNull = node.type === 'union' ? node.members?.filter((member) => member.type !== 'null') : undefined

  return nonNull?.length === 1 ? toEnumRef(nonNull[0]!) : undefined
}

/**
 * Returns the enum `$ref` typing `propertyName` in `nodes` when it holds every one of `values`, the
 * `memberOf` link of a discriminant literal.
 */
export function findEnumMemberOf({
  nodes,
  propertyName,
  values,
}: {
  nodes: Array<ast.SchemaNode>
  propertyName: string
  values: Array<DiscriminatorValue>
}): ast.RefSchemaNode | undefined {
  return nodes
    .flatMap((node) => ast.schema.findProperties({ node, propertyName }))
    .map((property) => toEnumRef(property.schema))
    .find((ref): ref is ast.RefSchemaNode => {
      const literals = ref?.schema ? ast.schema.getLiterals(ref.schema) : []
      return values.every((value) => literals.includes(value))
    })
}

/**
 * Whether every value of `node` has `propertyName`: an object that requires it, any part of an
 * intersection that does, or every alternative of a union, such as a single-member `oneOf` of a base.
 */
function requiresProperty(node: ast.SchemaNode, propertyName: string, visiting = new Set<ast.SchemaNode>()): boolean {
  if (visiting.has(node)) return false
  const next = new Set(visiting).add(node)
  const requires = (member: ast.SchemaNode) => requiresProperty(member, propertyName, next)

  switch (node.type) {
    case ast.schema.types.ref:
      return !!node.schema && requires(node.schema)
    case ast.schema.types.object:
      return node.properties.some((property) => property.name === propertyName && property.required)
    case ast.schema.types.intersection:
      return (node.members ?? []).some(requires)
    case ast.schema.types.union: {
      const alternatives = (node.members ?? []).filter((member) => member.type !== ast.schema.types.null)
      return alternatives.length > 0 && alternatives.every(requires)
    }
    default:
      return false
  }
}

/** Refs whose definition is being parsed again, so a union that includes its own member stops there. */
const reparsing = new Set<string>()

function reparse({
  ref,
  name,
  parse,
  refs,
}: { ref: string; name: string | null } & Pick<RequireDiscriminatorOptions, 'parse' | 'refs'>): ast.SchemaNode | null {
  const target = refs.resolve<SchemaObject>(ref, { report: false })
  if (!target) return null
  reparsing.add(ref)
  try {
    return parse({ schema: target, name })
  } finally {
    reparsing.delete(ref)
  }
}

type RequireDiscriminatorOptions = {
  node: ast.SchemaNode
  propertyName: string
  parse: ParseFn
  refs: Refs
}

/**
 * Keeps the discriminator of a pinned member required. When the member declares it optional, the
 * member is intersected with the same property schema marked required, which never collapses to `never`.
 *
 * A `$ref` member is parsed again under its emitted name, so the copy carries the name of the member's
 * own enum, such as `SedanTypeEnum`, and prints as that enum.
 */
function requireDiscriminator({ node, propertyName, parse, refs }: RequireDiscriminatorOptions): ast.SchemaNode {
  if (requiresProperty(node, propertyName)) return node
  if (!ast.schema.findProperties({ node, propertyName }).some((property) => ast.schema.getLiterals(property.schema).length > 0)) return node

  const refNode = ast.schema.narrow(node, 'ref')
  const ref = refNode?.ref?.startsWith(refs.schemaPrefix) ? refNode.ref : undefined
  if (ref && reparsing.has(ref)) return node
  const definition = ref ? reparse({ ref, name: ast.ref.getName(refNode), parse, refs }) : node
  if (!definition) return node
  const pinned = ast.schema.findProperties({ node: definition, propertyName }).find((property) => ast.schema.getLiterals(property.schema).length > 0)
  if (!pinned) return node

  return ast.factory.createSchema({
    type: 'intersection',
    members: [
      node,
      ast.factory.createSchema({
        type: 'object',
        primitive: 'object',
        properties: [ast.factory.createProperty({ name: propertyName, schema: pinned.schema, required: true })],
      }),
    ],
  })
}

// Every slice that pins values narrows the set, so only values they all allow count. Unpinned slices are ignored.
function intersect(slices: Array<Array<DiscriminatorValue | null>>): Array<DiscriminatorValue | null> {
  const pinned = slices.filter((values) => values.length > 0)
  return pinned.reduce((acc, values) => acc.filter((value) => values.includes(value)), pinned[0] ?? [])
}

/** Whether a property schema allows only literal values. The nullable form `anyOf: [{ enum }, { type: 'null' }]` does too. */
function pinsLiterals(property: SchemaObject | null | undefined): boolean {
  if (!property) return false
  const pins = (schema: SchemaObject) => Array.isArray(schema.enum) || schema.const !== undefined
  if (pins(property)) return true
  const members = ((property.anyOf ?? property.oneOf ?? []) as Array<SchemaObject>).filter((member) => member.type !== 'null')

  return members.length > 0 && members.every(pins)
}

/** Whether the schema, or a schema it composes, pins `propertyName` to literal values. `seen` holds the `$ref`s already followed. */
function pinsProperty({ schema, propertyName, refs, seen }: { schema: unknown; propertyName: string; refs: Refs; seen: Set<string> }): boolean {
  if (isReference(schema)) {
    if (seen.has(schema.$ref)) return false
    seen.add(schema.$ref)
  }
  const target = lookUp(schema, refs)
  if (!target) return false
  if (pinsLiterals(lookUp(target.properties?.[propertyName], refs))) return true
  const composed = target.allOf ?? target.oneOf ?? target.anyOf ?? []

  return composed.some((member) => pinsProperty({ schema: member, propertyName, refs, seen }))
}

export type NarrowOptions = {
  discriminator: DiscriminatorObject
  discriminatorMode: DiscriminatorMode
  sharedPropertiesNode: ast.SchemaNode | undefined
  parentType?: unknown
  parse: ParseFn
  name: string | null | undefined
  refs: Refs
}

/**
 * Returns the discriminator values that select `member`: its keys in `mapping`, or its schema name when there is no
 * `mapping`. The default member accepts every value outside `mapping`, so it has none.
 */
function getDiscriminatorKeys({ member, discriminator, refs }: { member: unknown } & Pick<NarrowOptions, 'discriminator' | 'refs'>): Array<string> {
  if (!isReference(member) || member.$ref === getDefaultMappingRef({ discriminator, refs })) return []
  if (discriminator.mapping) return findDiscriminators({ mapping: discriminator.mapping, ref: member.$ref, refs })
  const name = ast.ref.getName(member.$ref)
  if (!name || !refs.resolve(member.$ref, { report: false })) return []

  // Two different literals on one property collapse it to `never`, so a member that pins its own value keeps it.
  return pinsProperty({ schema: member, propertyName: discriminator.propertyName, refs, seen: new Set() }) ? [] : [name]
}

/** Whether the member allows only values that `mapping` gives it. */
function isPinnedTo({ node, propertyName, values }: { node: ast.SchemaNode; propertyName: string; values: Array<DiscriminatorValue> }): boolean {
  const pinned = memberValues(node, propertyName).filter((value) => value !== null)

  return pinned.length > 0 && pinned.every((value) => values.includes(value))
}

/** Creates the object that pins the discriminator, from the property the union declares when there is one. */
function createMemberDiscriminant({
  sharedPropertiesNode,
  propertyName,
  values,
  memberOf,
}: {
  sharedPropertiesNode: ast.SchemaNode | undefined
  propertyName: string
  values: Array<DiscriminatorValue>
  memberOf: ast.RefSchemaNode | undefined
}): ast.SchemaNode {
  const narrowed =
    sharedPropertiesNode && ast.macro.apply(sharedPropertiesNode, [macroDiscriminatorEnum({ propertyName, values, memberOf })], { depth: 'shallow' })
  const property = ast.schema.narrow(narrowed, 'object')?.properties.find((entry) => entry.name === propertyName)
  if (!property) return createDiscriminantNode({ propertyName, values, memberOf })

  return ast.factory.createSchema({ type: 'object', primitive: 'object', properties: [property] })
}

/** Parses one union member, and intersects it with its discriminant when the discriminator selects it by value. */
function narrowMember({
  member,
  discriminator,
  discriminatorMode,
  sharedPropertiesNode,
  parentType,
  parse,
  name,
  refs,
}: NarrowOptions & { member: unknown }): ast.SchemaNode {
  const { propertyName, mapping } = discriminator
  const node = parse({ schema: member as SchemaObject, name })
  const keys = getDiscriminatorKeys({ member, discriminator, refs })
  if (!keys.length || !isObjectLike(member, refs)) return node

  const values = typedKeys({ keys, propertyType: propertyTypeOf({ schema: member as ReferenceObject, propertyName, refs }) ?? parentType })
  const isPreserve = discriminatorMode === 'preserve'
  if (isPreserve && mapping && isPinnedTo({ node, propertyName, values })) return requireDiscriminator({ node, propertyName, parse, refs })
  const memberOf = isPreserve ? findEnumMemberOf({ nodes: [node], propertyName, values }) : undefined

  return ast.factory.createSchema({
    type: 'intersection',
    members: [node, createMemberDiscriminant({ sharedPropertiesNode, propertyName, values, memberOf })],
  })
}

/**
 * Narrows each `oneOf`/`anyOf` member with its discriminant value, intersecting the member's own
 * node with either the shared-properties slice carrying that value, or a synthetic discriminant
 * literal. The referenced child schema's own definition is left untouched — narrowing happens only
 * at this union usage site, which is what makes this mode "preserve" (as opposed to `propagate`,
 * which additionally patches the child schema's own definition in a post-pass).
 * In `preserve` mode, a member that already pins the discriminator to its mapped values is returned
 * unchanged, since a named TypeScript enum intersected with the same literal is `never`.
 */
export function narrowUnionMembers({ unionMembers, ...options }: NarrowOptions & { unionMembers: Array<unknown> }): Array<ast.SchemaNode> {
  return unionMembers.map((member) => narrowMember({ member, ...options }))
}

/**
 * Filters the discriminated members out of an `allOf` list: an `allOf` member that `$ref`s a
 * discriminated union's parent, where this schema is itself one of that union's children, is
 * dropped from `members` and its discriminant value collected instead — the same synthetic
 * literal `narrowUnionMembers` produces, so the emitted node stays a plain intersection rather
 * than nesting the whole parent union one level deeper.
 */
export function extractDiscriminatedAllOfMembers({
  allOfMembers,
  name,
  refs,
  narrowBase = false,
}: {
  allOfMembers: Array<SchemaObject | ReferenceObject>
  name: string | null | undefined
  refs: Refs
  /**
   * Also collects the child's discriminant values when the parent is a plain discriminated object, and keeps that parent in `members`.
   * The caller leaves it off for documents upgraded from Swagger 2.0 or OpenAPI 3.0.
   *
   * @default false
   */
  narrowBase?: boolean
}): {
  members: Array<SchemaObject | ReferenceObject>
  discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }>
} {
  const discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }> = []

  const members = allOfMembers.filter((item) => {
    if (!isReference(item) || !name) return true
    const deref = refs.resolve<SchemaObject>(item.$ref, { report: false })
    const discriminator = deref && getDiscriminator(deref)
    const parentUnion = deref?.oneOf ?? deref?.anyOf
    if (!deref || !discriminator) return true

    const childRef = `${refs.schemaPrefix}${name}`
    if (isDiscriminator(deref) && !parentUnion) {
      const own = narrowBase ? ownDiscriminantValues({ deref, discriminator, childRef, refs }) : undefined
      if (own) discriminantValues.push(own)

      return true
    }

    // The default child accepts every value outside `mapping`, so it drops the parent like a mapped child but gets no discriminant.
    const isDefault = childRef === getDefaultMappingRef({ discriminator, refs })
    const values = isDefault ? [] : findDiscriminators({ mapping: discriminator.mapping, ref: childRef, refs })
    if (values.length) discriminantValues.push(mappedDiscriminantValues({ deref, discriminator, childRef, values, refs }))

    // Only a `oneOf`/`anyOf` parent is replaced by its discriminant; any other parent stays in the intersection.
    return !isReplacedParent({ parentUnion, childRef, matched: isDefault || values.length > 0 })
  })

  return { members, discriminantValues }
}
