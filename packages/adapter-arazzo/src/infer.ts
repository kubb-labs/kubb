import { unescapePointerToken } from '@internals/utils'
import { ast } from '@kubb/kit'
import type { AdapterArazzoResolvedOptions } from './types.ts'

function createUnknownNode(unknownType: AdapterArazzoResolvedOptions['unknownType']): ast.SchemaNode {
  return ast.factory.createSchema({ type: unknownType })
}

function inlineObjectNode({
  unwrapped,
  unknownType,
  seen,
}: {
  unwrapped: Extract<ast.SchemaNode, { type: 'object' }>
  unknownType: AdapterArazzoResolvedOptions['unknownType']
  seen: WeakSet<ast.SchemaNode>
}): ast.SchemaNode {
  const extraProps =
    typeof unwrapped.additionalProperties === 'object' && unwrapped.additionalProperties
      ? { additionalProperties: inlineResolvedSchema(unwrapped.additionalProperties, unknownType, seen) }
      : {}
  return ast.factory.createSchema({
    ...unwrapped,
    name: null,
    pointer: undefined,
    properties: unwrapped.properties.map((prop) =>
      ast.factory.createProperty({
        name: prop.name,
        required: prop.required,
        schema: inlineResolvedSchema(prop.schema, unknownType, seen),
      }),
    ),
    ...extraProps,
  })
}

function inlineUnwrappedNode({
  unwrapped,
  unknownType,
  seen,
}: {
  unwrapped: ast.SchemaNode
  unknownType: AdapterArazzoResolvedOptions['unknownType']
  seen: WeakSet<ast.SchemaNode>
}): ast.SchemaNode {
  if (unwrapped.type === 'object') {
    return inlineObjectNode({ unwrapped, unknownType, seen })
  }

  if (unwrapped.type === 'array' || unwrapped.type === 'tuple') {
    return ast.factory.createSchema({
      ...unwrapped,
      name: null,
      pointer: undefined,
      items: unwrapped.items?.map((item) => inlineResolvedSchema(item, unknownType, seen)),
      ...(unwrapped.rest ? { rest: inlineResolvedSchema(unwrapped.rest, unknownType, seen) } : {}),
    })
  }

  if (unwrapped.type === 'union' || unwrapped.type === 'intersection' || unwrapped.type === 'not') {
    return ast.factory.createSchema({
      ...unwrapped,
      name: null,
      pointer: undefined,
      members: unwrapped.members?.map((member) => inlineResolvedSchema(member, unknownType, seen)) ?? [],
    })
  }

  return ast.factory.createSchema({
    ...unwrapped,
    name: null,
    pointer: undefined,
  } as Parameters<typeof ast.factory.createSchema>[0])
}

/**
 * Unwraps cross-spec `RefSchemaNode`s into self-contained anonymous AST nodes so downstream
 * schema plugins emit standalone types without dangling cross-spec imports.
 * Guards against cyclic schemas via an active recursion stack (`seen`).
 */
export function inlineResolvedSchema(
  node: ast.SchemaNode,
  unknownType: AdapterArazzoResolvedOptions['unknownType'] = 'unknown',
  seen: WeakSet<ast.SchemaNode> = new WeakSet(),
): ast.SchemaNode {
  if (seen.has(node)) {
    return createUnknownNode(unknownType)
  }

  const unwrapped = node.type === 'ref' ? ast.ref.getSchema(node) : node
  if (unwrapped.type === 'ref' || seen.has(unwrapped)) {
    return createUnknownNode(unknownType)
  }

  seen.add(node)
  if (unwrapped !== node) seen.add(unwrapped)

  try {
    return inlineUnwrappedNode({ unwrapped, unknownType, seen })
  } finally {
    seen.delete(node)
    if (unwrapped !== node) seen.delete(unwrapped)
  }
}

function joinDedupList(nodes: ReadonlyArray<ast.SchemaNode> | undefined, separator: string): string {
  return (nodes ?? []).map(schemaDedupKey).join(separator)
}

function schemaDedupKey(node: ast.SchemaNode): string {
  const prefix = `${node.type}:${Boolean(node.nullable)}`
  if (node.type === 'object') {
    const props = node.properties.map((p) => `${p.name}${p.required ? '' : '?'}:${schemaDedupKey(p.schema)}`).join(',')
    return `${prefix}:{${props}}`
  }
  if (node.type === 'enum') {
    return `${prefix}:${JSON.stringify(node.enumValues ?? node.namedEnumValues ?? [])}`
  }
  if ('items' in node) return `${prefix}:[${joinDedupList(node.items, ',')}]`
  if ('members' in node) return `${prefix}:(${joinDedupList(node.members, '|')})`
  return prefix
}

function resolveUnionSegment({
  members,
  segment,
  unknownType,
}: {
  members: ReadonlyArray<ast.SchemaNode>
  segment: string
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode | undefined {
  const nonNull = members.filter((member) => ast.ref.getSchema(member).type !== 'null')
  if (nonNull.length === 0) return undefined

  const deduped = new Map<string, ast.SchemaNode>()
  for (const member of nonNull) {
    const next = resolveSegment({ current: member, segment, unknownType })
    if (!next) return undefined
    const inlined = inlineResolvedSchema(next, unknownType)
    const key = schemaDedupKey(inlined)
    if (!deduped.has(key)) deduped.set(key, inlined)
  }

  const unique = [...deduped.values()]
  const hasNull = nonNull.length < members.length
  if (unique.length === 1) {
    const single = unique[0]!
    return hasNull ? { ...single, nullable: true } : single
  }
  return ast.factory.createSchema({
    type: 'union',
    members: unique,
    ...(hasNull ? { nullable: true } : {}),
  })
}

function resolveSequenceElement(resolved: Extract<ast.SchemaNode, { type: 'array' | 'tuple' }>, segment: string): ast.SchemaNode | undefined {
  if (!/^\d+$/.test(segment)) return undefined
  const index = Number(segment)
  return resolved.type === 'tuple' ? (resolved.items?.[index] ?? resolved.rest) : resolved.items?.[0]
}

function resolveSegment({
  current,
  segment,
  unknownType,
}: {
  current: ast.SchemaNode
  segment: string
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode | undefined {
  const resolved = current.type === 'ref' ? ast.ref.getSchema(current) : current
  if (resolved.type === 'array' || resolved.type === 'tuple') {
    return resolveSequenceElement(resolved, segment)
  }
  if (resolved.type === 'union') {
    return resolveUnionSegment({ members: resolved.members ?? [], segment, unknownType })
  }
  return ast.schema.findProperties({ node: resolved, propertyName: segment })[0]?.schema
}

/**
 * Walks an RFC 6901 JSON Pointer (`#/id`, `#/orderState`, `#/items/0`) against an `ast.SchemaNode`.
 */
export function walkSchemaPointer(
  root: ast.SchemaNode | undefined,
  pointer: string,
  unknownType: AdapterArazzoResolvedOptions['unknownType'] = 'unknown',
): ast.SchemaNode {
  if (!root) {
    return createUnknownNode(unknownType)
  }

  const clean = pointer.replace(/^#\/?/, '')
  if (!clean) {
    return inlineResolvedSchema(root, unknownType)
  }

  let current: ast.SchemaNode | undefined = root
  for (const rawSeg of clean.split('/')) {
    if (!current) {
      return createUnknownNode(unknownType)
    }
    current = resolveSegment({ current, segment: unescapePointerToken(rawSeg), unknownType })
  }

  return current ? inlineResolvedSchema(current, unknownType) : createUnknownNode(unknownType)
}

function walkDotSegments({
  root,
  segments,
  unknownType,
}: {
  root: ast.SchemaNode | undefined
  segments: ReadonlyArray<string>
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode | undefined {
  let current = root
  for (const seg of segments) {
    if (!current || !seg) return undefined
    current = resolveSegment({ current, segment: seg, unknownType })
  }
  return current
}

function walkExprSuffix({
  root,
  suffix,
  unknownType,
}: {
  root: ast.SchemaNode | undefined
  suffix: string
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  if (!root) return createUnknownNode(unknownType)
  if (!suffix || suffix === '#') return inlineResolvedSchema(root, unknownType)

  const hashIdx = suffix.indexOf('#')
  const dotPart = hashIdx === -1 ? suffix : suffix.slice(0, hashIdx)
  const pointerPart = hashIdx === -1 ? '' : suffix.slice(hashIdx)

  const afterDots = dotPart ? walkDotSegments({ root, segments: dotPart.split('.').filter(Boolean), unknownType }) : root
  if (!afterDots) return createUnknownNode(unknownType)
  return pointerPart ? walkSchemaPointer(afterDots, pointerPart, unknownType) : inlineResolvedSchema(afterDots, unknownType)
}

function findPreferredContent(res: ast.ResponseNode): ast.SchemaNode | undefined {
  const content = res.content ?? []
  const jsonEntry = content.find((entry) => entry.contentType === 'application/json' || entry.contentType.endsWith('+json'))
  if (jsonEntry?.schema) return jsonEntry.schema
  const nonEmpty = content.find((entry) => entry.contentType !== '' && entry.schema)
  return nonEmpty?.schema ?? content[0]?.schema
}

function hasBodyContent(res: ast.ResponseNode): boolean {
  return Boolean(res.content?.some((entry) => entry.contentType !== '' && entry.schema))
}

/**
 * Picks the primary 2xx response node from an operation, preferring responses that declare body content.
 */
function pickSuccessResponse(operation: ast.OperationNode): ast.ResponseNode | undefined {
  let best: ast.ResponseNode | undefined
  let bestRank = 4

  for (const res of operation.responses) {
    if (!res.statusCode.startsWith('2')) continue
    const isPreferred = res.statusCode === '200' || res.statusCode === '201'
    const rank = (hasBodyContent(res) ? 0 : 2) + (isPreferred ? 0 : 1)
    if (rank === 0) return res
    if (rank < bestRank) {
      best = res
      bestRank = rank
    }
  }

  return best
}

/**
 * Picks the primary 2xx success response schema from an operation node (preferring JSON media types).
 */
function pickSuccessResponseSchema(operation: ast.OperationNode): ast.SchemaNode | undefined {
  const res = pickSuccessResponse(operation)
  return res ? findPreferredContent(res) : undefined
}

function inferResponseHeader({
  headerExpr,
  operation,
  unknownType,
}: {
  headerExpr: string
  operation: ast.OperationNode | undefined
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const headerName = headerExpr.toLowerCase()
  const successRes = operation ? pickSuccessResponse(operation) : undefined
  const headerParam = successRes?.headers?.find((header) => header.name.toLowerCase() === headerName)
  return headerParam ? inlineResolvedSchema(headerParam.schema, unknownType) : ast.factory.createSchema({ type: 'string', primitive: 'string' })
}

const STEP_OUTPUT_EXPR = /^([^.#]+)\.outputs\.([^.#]+)([.#].*)?$/

function inferStepOutputRef({
  expr,
  stepOutputMap,
  unknownType,
}: {
  expr: string
  stepOutputMap: Map<string, Map<string, ast.SchemaNode>>
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const match = STEP_OUTPUT_EXPR.exec(expr.slice('$steps.'.length))
  if (!match?.[1] || !match[2]) return createUnknownNode(unknownType)
  const stepOut = stepOutputMap.get(match[1])?.get(match[2])
  return walkExprSuffix({ root: stepOut, suffix: match[3] ?? '', unknownType })
}

function inferSubWorkflowOutputRef({
  expr,
  subWorkflowOutputs,
  unknownType,
}: {
  expr: string
  subWorkflowOutputs: Map<string, ast.SchemaNode> | undefined
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const afterPrefix = expr.slice('$outputs.'.length)
  const tailIdx = afterPrefix.search(/[.#]/)
  const outKey = tailIdx === -1 ? afterPrefix : afterPrefix.slice(0, tailIdx)
  const found = outKey ? subWorkflowOutputs?.get(outKey) : undefined
  return walkExprSuffix({ root: found, suffix: tailIdx === -1 ? '' : afterPrefix.slice(tailIdx), unknownType })
}

function inferResponseBodyExpr({
  clean,
  operation,
  unknownType,
}: {
  clean: string
  operation: ast.OperationNode | undefined
  unknownType: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const bodySchema = operation ? pickSuccessResponseSchema(operation) : undefined
  return walkExprSuffix({ root: bodySchema, suffix: clean.slice('$response.body'.length), unknownType })
}

function inferPrefixedExpr(
  clean: string,
  {
    stepOutputMap,
    operation,
    subWorkflowOutputs,
    inputSchema,
    unknownType,
  }: {
    stepOutputMap: Map<string, Map<string, ast.SchemaNode>>
    operation?: ast.OperationNode
    subWorkflowOutputs?: Map<string, ast.SchemaNode>
    inputSchema?: ast.SchemaNode
    unknownType: AdapterArazzoResolvedOptions['unknownType']
  },
): ast.SchemaNode {
  if (clean.startsWith('$response.header.')) {
    return inferResponseHeader({ headerExpr: clean.slice('$response.header.'.length), operation, unknownType })
  }
  if (/^\$response\.body(?:$|[#.])/.test(clean)) {
    return inferResponseBodyExpr({ clean, operation, unknownType })
  }
  if (/^\$inputs(?:[.#]|$)/.test(clean)) {
    return walkExprSuffix({ root: inputSchema, suffix: clean.slice('$inputs'.length), unknownType })
  }
  if (clean.startsWith('$outputs.')) {
    return inferSubWorkflowOutputRef({ expr: clean, subWorkflowOutputs, unknownType })
  }
  if (clean.startsWith('$steps.')) {
    return inferStepOutputRef({ expr: clean, stepOutputMap, unknownType })
  }
  return createUnknownNode(unknownType)
}

/**
 * Statically infers the AST schema of an Arazzo 1.x runtime expression.
 */
export function inferExprSchema({
  expr,
  stepOutputMap,
  operation,
  subWorkflowOutputs,
  inputSchema,
  unknownType = 'unknown',
}: {
  expr: string
  stepOutputMap: Map<string, Map<string, ast.SchemaNode>>
  operation?: ast.OperationNode
  subWorkflowOutputs?: Map<string, ast.SchemaNode>
  inputSchema?: ast.SchemaNode
  unknownType?: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const clean = expr.trim()
  const wrapped = /^\{(\$[^}]+)\}$/.exec(clean)
  if (wrapped?.[1] && !wrapped[1].includes('{')) {
    return inferExprSchema({ expr: wrapped[1], stepOutputMap, operation, subWorkflowOutputs, inputSchema, unknownType })
  }

  if (clean.includes('{') && clean.includes('}')) {
    return ast.factory.createSchema({ type: 'string', primitive: 'string' })
  }
  if (clean === '$statusCode') {
    return ast.factory.createSchema({ type: 'integer', primitive: 'integer' })
  }

  return inferPrefixedExpr(clean, { stepOutputMap, operation, subWorkflowOutputs, inputSchema, unknownType })
}
