import { ast, macroDedupeUnion, mergeAdjacentObjectsLazy } from '@kubb/kit'
import { getFormatType, numericFormats, SCHEMA_REF_PREFIX } from '../../constants.ts'
import { getExternalDocs, isDiscriminator, isLegacyDocument, isNullable, isReference, pickExtensions } from '../../oas.ts'
import type { Refs } from '../../refs.ts'
import type { ReferenceObject, SchemaObject } from '../../types.ts'
import { createNode } from '../createNode.ts'
import {
  createDiscriminantNode,
  findEnumMemberOf,
  getDefaultMappingRef,
  removeInheritedDiscriminator,
  extractDiscriminatedAllOfMembers,
  narrowUnionMembers,
  propertyTypeOf,
} from '../discriminator/preserve.ts'
import type { ConvertContext } from '../parseSchema.ts'
import { extractExamples, hasSeveralPatterns } from '../schemaShape.ts'
import { convertAnnotatedEnum } from './annotatedEnum.ts'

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
function resolveUnionMembers(members: Array<unknown>, siblingProperties: Record<string, unknown>): Array<unknown> {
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
 * Enriches a schema object, and any `oneOf` or `anyOf` branches on it, with properties from sibling schemas.
 */
function resolveUnionSchema(schema: SchemaObject, siblingProperties: Record<string, unknown>): SchemaObject {
  const resolvedSchema = (resolveUnionMembers([schema], siblingProperties)[0] as SchemaObject) ?? schema
  const next: SchemaObject = { ...resolvedSchema }
  if (schema.oneOf) {
    next.oneOf = resolveUnionMembers(schema.oneOf, siblingProperties) as typeof schema.oneOf
  }
  if (schema.anyOf) {
    next.anyOf = resolveUnionMembers(schema.anyOf, siblingProperties) as typeof schema.anyOf
  }
  return next
}

/** Keywords that narrow a string, number or array value. */
const narrowingKeys = new Set([
  'format',
  'minLength',
  'maxLength',
  'pattern',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
])

const lengthKeys = new Set(['minLength', 'maxLength'])
const stringKeys = new Set(['minLength', 'maxLength', 'pattern'])
const numericKeys = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'])

/** The keywords a format node keeps, by the type `getFormatType` gives the format. */
const keptByFormatType: Record<string, Set<string>> = {
  email: lengthKeys,
  url: lengthKeys,
  uuid: lengthKeys,
  number: numericKeys,
  integer: numericKeys,
}

const narrowableTypes = new Set(['string', 'number', 'integer', 'array'])

/** Keywords that make a schema a composition or a fixed set of values. */
const compositionKeys = new Set(['allOf', 'anyOf', 'oneOf', 'not', 'enum', 'const'])

/** The parser reads these into `conditionals` from the schema it was called with, so a merged copy leaves them out. */
const conditionalKeys = new Set(['if', 'then', 'else', 'dependentRequired', 'dependentSchemas'])

/** Spellings of one keyword: any of them next to a `$ref` replaces all of the target's. */
const spellings: Array<ReadonlyArray<string>> = [
  ['example', 'examples'],
  ['nullable', 'x-nullable'],
]

/**
 * Parses `{ $ref, ...keywords }` with the keywords merged into the target, or returns `undefined` to keep the reference.
 */
export function convertNarrowedRef({ schema, name, parse, refs, document }: ConvertContext): ast.SchemaNode | undefined {
  // Swagger 2.0 and OpenAPI 3.0 ignore keywords next to a `$ref`. OpenAPI 3.1 follows JSON Schema, which applies them.
  if (isLegacyDocument(document)) return undefined
  const { $ref, ...keywords } = schema

  return parseNarrowed({ member: { $ref: $ref! }, keywords, name, parse, refs })
}

/**
 * Parses `{ allOf: [member], ...keywords }` with the keywords merged into the member's target, or returns `undefined`.
 */
export function convertNarrowedAllOf({ schema, name, parse, refs }: ConvertContext): ast.SchemaNode | undefined {
  const hasConditionalMember = schema.allOf?.some((member) => isAnnotationMember(member) && Object.keys(member).some((key) => conditionalKeys.has(key)))
  if (hasConditionalMember) return undefined
  const { allOf, ...keywords } = mergeAnnotations(schema)

  return allOf?.length === 1 ? parseNarrowed({ member: allOf[0], keywords, name, parse, refs }) : undefined
}

/**
 * Follows `member` through aliases to a plain string, number or array target, checks that every keyword next to it
 * can merge, and parses the merge once per target and keywords. A target already being parsed keeps the reference.
 */
function parseNarrowed({
  member,
  keywords,
  name,
  parse,
  refs,
}: Pick<ConvertContext, 'name' | 'parse' | 'refs'> & { member: unknown; keywords: SchemaObject }): ast.SchemaNode | undefined {
  const usage = Object.entries(keywords).filter(([key]) => !conditionalKeys.has(key))
  if (!usage.some(([key]) => narrowingKeys.has(key))) return undefined
  // A new `format` node drops the narrowing keywords next to it that it does not keep, such as `pattern` on an email.
  const format = usage.find(([key]) => key === 'format')?.[1]
  if (typeof format === 'string' && usage.some(([key]) => key !== 'format' && narrowingKeys.has(key) && !formatKeeps({ format, type: 'string' }).has(key)))
    return undefined

  const { ref, target } = resolveAliasTarget({ member, refs })
  if (!isNarrowable(target) || !usage.every(([key, value]) => canMerge({ target, key, value }))) return undefined

  const parseMerged = () => parse({ schema: mergeKeywords({ target, usage }), name })
  if (!ref) return parseMerged()

  return refs.resolveMergedNode(ref, JSON.stringify([ref, name ?? null, usage]), parseMerged) ?? undefined
}

/**
 * Follows aliases, schemas that are only a `$ref`, to the schema they end at. A `$ref` with keywords of its own ends the walk.
 * `ref` is the last `$ref` in the chain, since an alias adds no keywords of its own.
 */
function resolveAliasTarget({ member, refs }: { member: unknown; refs: Refs }): { ref: string | undefined; target: unknown } {
  const seen = new Set<string>()
  let ref: string | undefined
  let target = member
  while (isReference(target) && Object.keys(target).length === 1 && !seen.has(target.$ref)) {
    ref = target.$ref
    seen.add(ref)
    target = refs.resolve(ref, { report: false })
  }

  return { ref, target }
}

/** Whether the target is one plain string, number or array schema. */
function isNarrowable(target: unknown): target is SchemaObject {
  if (!target || typeof target !== 'object' || isReference(target)) return false
  if (Object.keys(target).some((key) => compositionKeys.has(key))) return false
  const { type } = target as SchemaObject
  const types = (Array.isArray(type) ? type : [type]).filter((entry) => entry !== 'null')

  return types.length === 1 && narrowableTypes.has(types[0]!)
}

/** Whether a keyword next to a `$ref` replaces the target's: an annotation, `nullable` or an `x-` extension. */
function isOverride(key: string): boolean {
  return annotationKeys.has(key) || key === 'nullable' || key.startsWith('x-')
}

/** Whether a keyword next to a `$ref` merges into the target without changing how the target parses. */
function canMerge({ target, key, value }: { target: SchemaObject; key: string; value: unknown }): boolean {
  if (isOverride(key)) return true
  // A format node drops the keywords it does not keep, even one the target already has.
  if (typeof target.format === 'string' && key !== 'format' && !formatKeeps({ format: target.format, type: target.type }).has(key)) return false
  const own = (target as Record<string, unknown>)[key]
  if (own !== undefined) return own === value
  // A new `format` parses the merge as that format, whose node can drop the target's other keywords, such as `pattern`.
  if (key === 'format') return target.type === 'string' && Object.keys(target).every((targetKey) => targetKey === 'type' || isOverride(targetKey))

  return narrowingKeys.has(key)
}

/** The keywords the node for `format` on a `type` schema keeps, matching what `convertFormat` builds. */
function formatKeeps({ format, type }: { format: string; type: SchemaObject['type'] }): Set<string> {
  if (type === 'string' && numericFormats.has(format)) return stringKeys
  if (format === 'int64' || format === 'uint64') return numericKeys
  const formatType = getFormatType(format)
  if (formatType === 'string') return type === 'integer' || type === 'number' ? numericKeys : stringKeys

  return (formatType && keptByFormatType[formatType]) ?? new Set()
}

/** The target with the keywords next to a `$ref` on top. */
function mergeKeywords({ target, usage }: { target: SchemaObject; usage: Array<[string, unknown]> }): SchemaObject {
  const keys = new Set(usage.map(([key]) => key))
  const replaced = new Set(spellings.filter((group) => group.some((key) => keys.has(key))).flat())
  const kept = Object.entries(target).filter(([key]) => !replaced.has(key))

  return Object.fromEntries([...kept, ...usage]) as SchemaObject
}

/**
 * Converts a `$ref` schema into a `RefSchemaNode`.
 *
 * The resolved schema is stored in `node.schema`. Usage-site sibling fields
 * (description, readOnly, nullable, etc.) are stored directly on the ref node.
 * Use `ast.ref.mergeSchema(node)` in printers to get a merged view of both.
 * Circular refs are detected in `refs.resolveNode` and leave `schema` as `null`.
 */
export function convertRef({ schema, name, nullable, defaultValue, document, parse, refs, renames }: ConvertContext): ast.SchemaNode {
  const refPath = schema.$ref
  const resolvedSchema = refPath ? refs.resolveNode(refPath, parse) : null
  const ctx = { schema, name, nullable, defaultValue }

  // A `$ref` to a component the document never defines (a malformed spec) would otherwise emit an
  // import to a module that is never generated, leaving the output uncompilable. Fall back to
  // `unknown` so the rest of the schema still resolves. Only do this for a document that declares a
  // component registry — a registry-less fragment (e.g. a minimal `parse` call) parses refs
  // leniently, since the target is expected to live outside the fragment.
  // A circular ref still resolves, so only a `$ref` to a component the spec never declares is missing.
  if (refPath && document.components && refs.resolve(refPath, { report: false }) === null) {
    return createNode(ctx, { type: ast.schema.types.unknown })
  }

  // A target outside `components.schemas` is never emitted as its own file, so inline it. A circular
  // ref leaves `resolvedSchema` null and still becomes a ref node.
  if (refPath && !refPath.startsWith(SCHEMA_REF_PREFIX) && resolvedSchema) {
    return ast.factory.createSchema({
      ...resolvedSchema,
      title: schema.title ?? resolvedSchema.title,
      description: schema.description ?? resolvedSchema.description,
      deprecated: schema.deprecated ?? resolvedSchema.deprecated,
      readOnly: schema.readOnly ?? resolvedSchema.readOnly,
      writeOnly: schema.writeOnly ?? resolvedSchema.writeOnly,
      default: defaultValue ?? resolvedSchema.default,
      name: name ?? resolvedSchema.name,
      nullable: nullable ?? resolvedSchema.nullable,
      extensions: pickExtensions({ ...resolvedSchema.extensions, ...schema }),
    })
  }

  const targetName = renames?.get(schema.$ref!)

  return createNode(ctx, {
    type: ast.schema.types.ref,
    name: ast.ref.getName(schema.$ref!),
    ref: schema.$ref,
    ...(targetName ? { targetName } : {}),
    schema: resolvedSchema,
  })
}

/**
 * `not`, `contains` and the `if`/`then`/`else` branches check a value and are not its type, so a subschema without a
 * type accepts every value there. A `void` from `emptySchemaType` or `unknownType` would reject them all, so it becomes
 * `unknown`, also behind a `$ref`.
 */
export function acceptAnyValue(node: ast.SchemaNode): ast.SchemaNode {
  return ast.node.transform(node, {
    schema: (child) => {
      if (child.type === ast.schema.types.void) return { ...child, type: ast.schema.types.unknown, primitive: 'unknown' }
      if (ast.ref.getSchema(child).type === ast.schema.types.void) return ast.factory.createSchema({ type: ast.schema.types.unknown })
      return undefined
    },
  })
}

/** Converts `{ ...rest, not: X }` into `intersection[rest, not[X]]`; a bare `required` inside `not` borrows the outer `properties`. */
export function convertNot({ schema, name, nullable, defaultValue, parse }: ConvertContext): ast.SchemaNode {
  // The parser reads the conditionals of `schema` onto the intersection, so `rest` leaves them out.
  const {
    not,
    if: _if,
    then: _then,
    else: _else,
    dependentRequired: _required,
    dependentSchemas: _schemas,
    ...rest
  } = schema as SchemaObject & { not: SchemaObject }
  const [subschema] = resolveUnionMembers([not], (rest.properties ?? {}) as Record<string, unknown>) as [SchemaObject]
  const notNode = ast.factory.createSchema({ type: ast.schema.types.not, members: [acceptAnyValue(parse({ schema: subschema }))] })
  const parsedRest = parse({ schema: rest, name })
  // A schema with only `not` allows every value the negation leaves, and the properties of `rest` keep their own type.
  const restNode: ast.SchemaNode =
    parsedRest.type === ast.schema.types.void ? { ...parsedRest, type: ast.schema.types.unknown, primitive: 'unknown' } : parsedRest

  return createNode({ schema, name, nullable, defaultValue }, { type: ast.schema.types.intersection, members: [restNode, notNode] })
}

/**
 * Keywords that describe a schema or conditionally constrain it, but add no structure.
 */
const annotationKeys = new Set(['description', 'title', 'example', 'examples', 'default', 'deprecated', 'readOnly', 'writeOnly', 'if', 'then', 'else'])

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
 * Whether the parent's own keywords become an intersection member: always beside `properties`, and
 * beside several patterns when the parent holds more than its type and annotations, such as `minLength`.
 */
function keepsOwnKeywords(schema: SchemaObject): boolean {
  if (schema.properties) return true
  if (!hasSeveralPatterns(schema)) return false

  return Object.keys(schema).some((key) => key !== 'allOf' && key !== 'type' && key !== 'nullable' && !annotationKeys.has(key))
}

/**
 * Whether a one-member `allOf` adds nothing but annotations, so it parses as that member.
 */
function isSingleMemberAllOf(schema: SchemaObject): boolean {
  return (
    schema.allOf!.length === 1 &&
    !schema.properties &&
    !(Array.isArray(schema.required) && schema.required.length) &&
    schema.additionalProperties === undefined &&
    !hasSeveralPatterns(schema)
  )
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

const singleMemberAnnotations = ['title', 'description', 'deprecated', 'readOnly', 'writeOnly', 'pattern', 'format'] as const

/**
 * Converts a single-member `allOf`, such as `allOf: [$ref]` with a description, to that member with
 * the outer annotations on top.
 */
function convertSingleMemberAllOf({ schema, name, nullable, parse }: Pick<ConvertContext, 'schema' | 'name' | 'nullable' | 'parse'>): ast.SchemaNode {
  const [memberSchema] = schema.allOf as Array<SchemaObject | ReferenceObject>
  const memberNode = parse({ schema: memberSchema! as SchemaObject, name })
  const { kind: _kind, ...memberNodeProps } = memberNode
  const mergedNullable = nullable || memberNode.nullable || undefined
  const mergedDefault = schema.default === null && mergedNullable ? undefined : (schema.default ?? memberNode.default)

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

// An alias, a schema that is only a `$ref`, is followed to its target.
function resolveAlias(item: SchemaObject | ReferenceObject, refs: Refs): SchemaObject | undefined {
  const seen = new Set<string>()
  let deref: SchemaObject | ReferenceObject | null | undefined = item
  while (deref && isReference(deref) && !seen.has(deref.$ref)) {
    seen.add(deref.$ref)
    deref = refs.resolve<SchemaObject>(deref.$ref)
  }
  return deref && !isReference(deref) ? deref : undefined
}

/**
 * Creates a required single-property member for each key in `required` that the outer `properties`
 * leave out, taking the property schema from the first `allOf` member that declares it.
 */
function createRequiredKeyMembers({ schema, name, parse, refs }: Pick<ConvertContext, 'schema' | 'name' | 'parse' | 'refs'>): Array<ast.SchemaNode> {
  const outerKeys = new Set(Object.keys(schema.properties ?? {}))
  const missingRequired = (Array.isArray(schema.required) ? schema.required : []).filter((key) => !outerKeys.has(key))
  if (!missingRequired.length) return []

  const resolvedMembers = (schema.allOf as Array<SchemaObject | ReferenceObject>).flatMap((item) => resolveAlias(item, refs) ?? [])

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
function createOwnKeywordsMember({ schema, name, parse }: Pick<ConvertContext, 'schema' | 'name' | 'parse'>): Array<ast.SchemaNode> {
  if (!keepsOwnKeywords(schema)) return []
  const { allOf: _allOf, if: _if, then: _then, else: _else, dependentRequired: _required, dependentSchemas: _schemas, ...ownKeywords } = schema

  return [{ ...parse({ schema: ownKeywords, name }), name: undefined }]
}

/**
 * Converts an `allOf` schema into a flattened node or an `IntersectionSchemaNode`.
 */
export function convertAllOf(context: ConvertContext): ast.SchemaNode {
  const { name, nullable, defaultValue, parse, refs, discriminatorMode } = context
  const schema = mergeAnnotations(context.schema)

  if (isSingleMemberAllOf(schema)) return convertSingleMemberAllOf({ schema, name, nullable, parse })

  const { members: discriminatedAllOf, discriminantValues } = extractDiscriminatedAllOfMembers({
    allOfMembers: removeInheritedDiscriminator({ members: schema.allOf as Array<SchemaObject | ReferenceObject>, refs }),
    name,
    refs,
  })
  const siblingProperties = collectSiblingProperties(schema.allOf as Array<SchemaObject | ReferenceObject>, refs, schema.properties)
  const allOfMembers = discriminatedAllOf.map((s) =>
    parse({ schema: (isReference(s) ? s : resolveUnionSchema(s as SchemaObject, siblingProperties)) as SchemaObject, name }),
  )
  const syntheticMembers = [...createRequiredKeyMembers({ schema, name, parse, refs }), ...createOwnKeywordsMember({ schema, name, parse })]
  const discriminants = createAllOfDiscriminants({ discriminantValues, members: [...allOfMembers, ...syntheticMembers], discriminatorMode })

  return createNode(
    { schema, name, nullable, defaultValue },
    {
      type: ast.schema.types.intersection,
      members: [...mergeAdjacentObjectsLazy(allOfMembers), ...mergeAdjacentObjectsLazy([...syntheticMembers, ...discriminants])],
    },
  )
}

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
    // A sibling `enum` restricts the union too. A 3.0 `nullable: true`, which the upgrade turns into a `null` member, keeps `null` allowed.
    const nullable =
      context.nullable ||
      [...(union.oneOf ?? []), ...(union.anyOf ?? [])].some((member) => {
        const resolved = isReference(member) ? context.refs.resolve<SchemaObject>(member.$ref, { report: false }) : (member as SchemaObject)
        return !!resolved && !isReference(resolved) && isNullable(resolved, context.document)
      })
    const enumSchema: SchemaObject = { type: union.type, enum: nullable && isLegacyDocument(context.document) ? [...values, null] : values }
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
