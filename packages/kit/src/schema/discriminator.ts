import { isReference } from '@internals/utils'
import { ast } from '@kubb/ast'
import { enumPrimitive, macroDiscriminatorEnum } from '../macros/macroDiscriminatorEnum.ts'
import { getNamedRef } from './guards.ts'
import type { Refs } from './refs.ts'
import type { ParseSchema } from './schemaRules.ts'
import type { SchemaNames } from './schemaParser.ts'
import type { ReferenceObject, SchemaObject } from './types.ts'

/**
 * Tells which member of a `oneOf` or `anyOf` a value is, by the value of one property.
 */
export type Discriminator = {
  propertyName?: string
  /**
   * The `$ref` that each value of the property stands for. Without it, the value is the name of the schema.
   */
  mapping?: Record<string, string>
  /**
   * The `$ref` for a value that `mapping` does not list.
   */
  defaultRef?: string
}

export type DiscriminatorRuleOptions = {
  /**
   * The keyword that holds the discriminator of a schema.
   */
  keyword: string
  /**
   * Reads the value of the keyword.
   */
  read(value: unknown): Discriminator | undefined
  /**
   * In `'preserve'` mode, a union member whose schema already pins the property to its mapped values stays whole. With
   * `'propagate'`, the adapter sets the value on the members itself.
   *
   * @default 'preserve'
   */
  mode?: 'preserve' | 'propagate'
  /**
   * Also narrows a child of a plain object with a discriminator, and lets that object stand for its own name.
   *
   * @default true
   */
  narrowBase?: boolean
}

export type DiscriminatorConfig = Required<DiscriminatorRuleOptions>

export type DiscriminatorValue = string | number | boolean

export type NamedDiscriminator = Discriminator & { propertyName: string }

export function getDiscriminator(schema: SchemaObject | undefined, { keyword, read }: DiscriminatorConfig): Discriminator | undefined {
  const value = (schema as Record<string, unknown> | undefined)?.[keyword]

  return value === undefined ? undefined : read(value)
}

export function getNamedDiscriminator(schema: SchemaObject | undefined, config: DiscriminatorConfig): NamedDiscriminator | undefined {
  const discriminator = getDiscriminator(schema, config)

  return discriminator?.propertyName === undefined ? undefined : (discriminator as NamedDiscriminator)
}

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
 * Adds the schema's own name to the mapping keys when it is a named schema whose discriminator
 * property is a string or has no declared type and no `enum` or `const`, since a base without a child is valid on its own.
 * The caller skips it without `narrowBase`.
 */
export function includeOwnName({
  keys,
  propertyName,
  propertyType,
  schema,
  name,
  names,
  refs,
}: {
  keys: Array<string>
  propertyName: string
  propertyType: unknown
  schema: SchemaObject
  name: string | null | undefined
  names: SchemaNames | undefined
  refs: Refs
}): Array<string> {
  if (!name || keys.includes(name) || !getNamedRef({ names, refs, name, schema })) return keys
  if (propertyType !== undefined && propertyType !== 'string') return keys
  if (declaresValues(schema.properties?.[propertyName])) return keys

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
  config,
}: {
  deref: SchemaObject
  discriminator: NamedDiscriminator
  childRef: string
  refs: Refs
  config: DiscriminatorConfig
}): { propertyName: string; values: Array<DiscriminatorValue> } | undefined {
  const own = Object.entries(discriminator.mapping ?? {}).filter(([, value]) => value === childRef)
  const keys = getMappingKeys({ discriminator: { propertyName: discriminator.propertyName, mapping: Object.fromEntries(own) }, refs, config })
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
  discriminator: NamedDiscriminator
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
  const deref = (value: SchemaObject | ReferenceObject | undefined) =>
    value && isReference(value) ? refs.resolve<SchemaObject>(value.$ref, { report: false }) : value

  if (schema && isReference(schema)) {
    if (seen.has(schema.$ref)) return undefined
    seen.add(schema.$ref)
  }

  const resolved = deref(schema) as SchemaObject | undefined
  const type =
    (deref(resolved?.properties?.[propertyName] as SchemaObject | ReferenceObject | undefined) as SchemaObject | undefined)?.type ??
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

/**
 * Returns every discriminator key whose mapping value matches `ref`, in mapping order.
 *
 * A mapping may point several keys at the same schema, in which case the member has to be
 * narrowed to all of them — keeping only the first would drop the rest from the union.
 *
 * @example
 * ```ts
 * findDiscriminators({ mapping: { dog: '#/components/schemas/Dog', hound: '#/components/schemas/Dog' }, ref: '#/components/schemas/Dog' }) // ['dog', 'hound']
 * ```
 */
export function findDiscriminators({ mapping, ref }: { mapping: Record<string, string> | undefined; ref: string | undefined }): Array<string> {
  if (!mapping || !ref) return []
  return Object.entries(mapping)
    .filter(([, value]) => value === ref)
    .map(([key]) => key)
}

/**
 * Finds the discriminator a schema declares itself or through an inline `allOf` member.
 */
function findDiscriminator(schema: SchemaObject, config: DiscriminatorConfig): NamedDiscriminator | undefined {
  return getNamedDiscriminator(schema, config) ?? schema.allOf?.map((member) => getNamedDiscriminator(member as SchemaObject, config)).find(Boolean)
}

/**
 * Lists the mapping keys of a discriminator plus the keys of the nested discriminators its mapped
 * schemas declare on the same property, so a root `$type` accepts values from every level.
 */
export function getMappingKeys({
  discriminator: { propertyName, mapping },
  refs,
  config,
  seen = new Set<string>(),
}: {
  discriminator: NamedDiscriminator
  refs: Refs
  config: DiscriminatorConfig
  seen?: Set<string>
}): Array<string> {
  return Object.entries(mapping ?? {}).flatMap(([key, target]) => {
    if (seen.has(target)) return [key]
    seen.add(target)

    const resolved = refs.resolve<SchemaObject>(target, { report: false })
    const nested = resolved && findDiscriminator(resolved, config)

    return nested?.propertyName === propertyName ? [key, ...getMappingKeys({ discriminator: nested, refs, config, seen })] : [key]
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
  config,
}: {
  members: Array<SchemaObject | ReferenceObject>
  refs: Refs
  config: DiscriminatorConfig
}): Array<SchemaObject | ReferenceObject> {
  const inherited = new Set(
    members.flatMap((member) => {
      const parent = isReference(member) ? refs.resolve<SchemaObject>(member.$ref, { report: false }) : null
      return (parent && findDiscriminator(parent, config)?.propertyName) || []
    }),
  )

  return members.map((member) => {
    if (isReference(member) || member.oneOf || member.anyOf) return member
    const own = getNamedDiscriminator(member, config)
    if (!own || !inherited.has(own.propertyName)) return member
    const { [config.keyword]: _discriminator, ...rest } = member as Record<string, unknown>

    return rest
  })
}

/**
 * Whether a member can carry the discriminator property. A discriminator is only a hint, so an array
 * or primitive member keeps its own type instead of an intersection no value can satisfy.
 */
function isObjectLike(member: unknown, refs: Refs): boolean {
  const schema = isReference(member) ? refs.resolve<SchemaObject>(member.$ref, { report: false }) : (member as SchemaObject | undefined)
  const type = schema?.type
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
  parse: ParseSchema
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
  const ref = refNode?.ref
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

/**
 * Narrows each `oneOf`/`anyOf` member with its discriminant value, intersecting the member's own
 * node with either the shared-properties slice carrying that value, or a synthetic discriminant
 * literal. The referenced child schema's own definition is left untouched — narrowing happens only
 * at this union usage site, which is what makes this mode "preserve" (as opposed to `propagate`,
 * which additionally patches the child schema's own definition in a post-pass).
 * In `preserve` mode, a member that already pins the discriminator to its mapped values is returned
 * unchanged, since a named TypeScript enum intersected with the same literal is `never`.
 */
export function narrowUnionMembers({
  unionMembers,
  discriminator,
  discriminatorMode,
  sharedPropertiesNode,
  parentType,
  parse,
  name,
  refs,
}: {
  unionMembers: Array<unknown>
  discriminator: NamedDiscriminator | undefined
  discriminatorMode: DiscriminatorConfig['mode']
  sharedPropertiesNode: ast.SchemaNode | undefined
  parentType?: unknown
  parse: ParseSchema
  name: string | null | undefined
  refs: Refs
}): Array<ast.SchemaNode> {
  function pickDiscriminatorPropertyNode(node: ast.SchemaNode, propertyName: string): ast.SchemaNode | null {
    const objectNode = ast.schema.narrow(node, 'object')
    const discriminatorProperty = objectNode?.properties?.find((property) => property.name === propertyName)

    if (!discriminatorProperty) {
      return null
    }

    return ast.factory.createSchema({
      type: 'object',
      primitive: 'object',
      properties: [discriminatorProperty],
    })
  }

  function implicitDiscriminantValue(member: unknown): string | null {
    if (!discriminator || discriminator.mapping || !isReference(member)) return null
    const value = ast.ref.getName(member.$ref)
    if (!value) return null
    // Silent walk — the reporting resolve() would flag missing refs as errors during speculative lookup.
    const variant = refs.resolve<SchemaObject>(member.$ref, { report: false })
    if (!variant) return null

    const propertyName = discriminator.propertyName
    // Intersecting two different literals on the same property collapses it to `never`,
    // so skip folding the implicit name when the variant already pins the discriminator.
    const seen = new Set([member.$ref])

    /** Whether the variant, or a schema it composes, pins the discriminator property to literal values. */
    function constrains(v: SchemaObject): boolean {
      const prop = v.properties?.[propertyName]
      const resolved = prop && isReference(prop) ? refs.resolve<SchemaObject>(prop.$ref, { report: false }) : (prop as SchemaObject | undefined)
      const pins = (candidate: SchemaObject) => Array.isArray(candidate.enum) || candidate.const !== undefined
      // The nullable form `anyOf: [{ enum }, { type: 'null' }]` pins the value, a plain `string` member does not.
      const members = ((resolved?.anyOf ?? resolved?.oneOf ?? []) as Array<SchemaObject>).filter((member) => member.type !== 'null')
      if (resolved && (pins(resolved) || (members.length > 0 && members.every(pins)))) return true
      const composition = v.allOf ?? v.oneOf ?? v.anyOf
      if (!composition) return false

      return composition.some((m) => {
        if (!isReference(m)) return constrains(m as SchemaObject)
        if (seen.has(m.$ref)) return false
        seen.add(m.$ref)
        const r = refs.resolve<SchemaObject>(m.$ref, { report: false })
        return r ? constrains(r) : false
      })
    }

    return constrains(variant) ? null : value
  }

  function findMemberOf({ node, values }: { node: ast.SchemaNode; values: Array<DiscriminatorValue> }): ast.RefSchemaNode | undefined {
    if (discriminatorMode !== 'preserve' || !discriminator) return undefined

    return findEnumMemberOf({ nodes: [node], propertyName: discriminator.propertyName, values })
  }

  function isPinnedToMapping({ node, values }: { node: ast.SchemaNode; values: Array<DiscriminatorValue> }): boolean {
    if (discriminatorMode !== 'preserve' || !discriminator) return false
    const pinned = memberValues(node, discriminator.propertyName).filter((value) => value !== null)

    return pinned.length > 0 && pinned.every((value) => values.some((mapped) => mapped === value))
  }

  const defaultRef = discriminator?.defaultRef

  return unionMembers.map((s) => {
    const ref = isReference(s) ? s.$ref : undefined
    // The default member accepts every value outside `mapping`, so it is never narrowed.
    const isDefault = ref !== undefined && ref === defaultRef
    const mappedValues = isDefault ? [] : findDiscriminators({ mapping: discriminator?.mapping, ref })
    const implicitValue = mappedValues.length || isDefault ? null : implicitDiscriminantValue(s)
    const propertyType = propertyTypeOf({ schema: s as SchemaObject, propertyName: discriminator?.propertyName ?? '', refs }) ?? parentType
    const discriminatorValues = typedKeys({ keys: mappedValues.length ? mappedValues : implicitValue ? [implicitValue] : [], propertyType })
    const memberNode = parse({ schema: s as SchemaObject, name })

    if (!discriminatorValues.length || !discriminator || !isObjectLike(s, refs)) {
      return memberNode
    }
    if (mappedValues.length > 0 && isPinnedToMapping({ node: memberNode, values: discriminatorValues })) {
      return requireDiscriminator({ node: memberNode, propertyName: discriminator.propertyName, parse, refs })
    }

    const memberOf = findMemberOf({ node: memberNode, values: discriminatorValues })
    const narrowedDiscriminatorNode = sharedPropertiesNode
      ? pickDiscriminatorPropertyNode(
          ast.macro.apply(sharedPropertiesNode, [macroDiscriminatorEnum({ propertyName: discriminator.propertyName, values: discriminatorValues, memberOf })], {
            depth: 'shallow',
          }),
          discriminator.propertyName,
        )
      : undefined

    return ast.factory.createSchema({
      type: 'intersection',
      members: [
        memberNode,
        narrowedDiscriminatorNode ??
          createDiscriminantNode({
            propertyName: discriminator.propertyName,
            values: discriminatorValues,
            memberOf,
          }),
      ],
    })
  })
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
  names,
  config,
  narrowBase = false,
}: {
  allOfMembers: Array<SchemaObject | ReferenceObject>
  name: string | null | undefined
  refs: Refs
  names: SchemaNames | undefined
  config: DiscriminatorConfig
  /**
   * Also collects the child's discriminant values when the parent is a plain discriminated object, and keeps that parent in `members`.
   *
   * @default false
   */
  narrowBase?: boolean
}): {
  members: Array<SchemaObject | ReferenceObject>
  discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }>
} {
  const discriminantValues: Array<{ propertyName: string; values: Array<DiscriminatorValue> }> = []

  const childRef = name ? names?.getRef(name) : undefined

  const members = allOfMembers.filter((item) => {
    if (!isReference(item) || !childRef) return true
    const deref = refs.resolve<SchemaObject>(item.$ref, { report: false })
    const discriminator = deref && findDiscriminator(deref, config)
    const parentUnion = deref?.oneOf ?? deref?.anyOf
    if (!deref || !discriminator) return true

    if (!parentUnion && getNamedDiscriminator(deref, config)) {
      const own = narrowBase ? ownDiscriminantValues({ deref, discriminator, childRef, refs, config }) : undefined
      if (own) discriminantValues.push(own)

      return true
    }

    // The default child accepts every value outside `mapping`, so it drops the parent like a mapped child but gets no discriminant.
    const isDefault = childRef === discriminator.defaultRef
    const values = isDefault ? [] : findDiscriminators({ mapping: discriminator.mapping, ref: childRef })
    if (values.length) discriminantValues.push(mappedDiscriminantValues({ deref, discriminator, childRef, values, refs }))

    // Only a `oneOf`/`anyOf` parent is replaced by its discriminant; any other parent stays in the intersection.
    return !isReplacedParent({ parentUnion, childRef, matched: isDefault || values.length > 0 })
  })

  return { members, discriminantValues }
}
