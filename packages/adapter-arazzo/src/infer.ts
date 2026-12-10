import { unescapePointerToken } from '@internals/utils'
import { ast } from '@kubb/kit'
import type { AdapterArazzoResolvedOptions } from './types.ts'

function createUnknownNode(unknownType: AdapterArazzoResolvedOptions['unknownType']): ast.SchemaNode {
  return ast.factory.createSchema({ type: unknownType })
}

function inlineObjectNode(
  unwrapped: Extract<ast.SchemaNode, { type: 'object' }>,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
  seen: WeakSet<ast.SchemaNode>,
): ast.SchemaNode {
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

function inlineUnwrappedNode(
  unwrapped: ast.SchemaNode,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
  seen: WeakSet<ast.SchemaNode>,
): ast.SchemaNode {
  if (unwrapped.type === 'object') {
    return inlineObjectNode(unwrapped, unknownType, seen)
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
    return {
      ...unwrapped,
      name: null,
      pointer: undefined,
      members: unwrapped.members?.map((member) => inlineResolvedSchema(member, unknownType, seen)),
    }
  }

  return { ...unwrapped, name: null, pointer: undefined }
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
    return inlineUnwrappedNode(unwrapped, unknownType, seen)
  } finally {
    seen.delete(node)
    if (unwrapped !== node) seen.delete(unwrapped)
  }
}

function schemaDedupKey(node: ast.SchemaNode): string {
  if (node.type === 'object') {
    return `object:${Boolean(node.nullable)}:{${node.properties.map((p) => `${p.name}${p.required ? '' : '?'}:${schemaDedupKey(p.schema)}`).join(',')}}`
  }
  if (node.type === 'array' || node.type === 'tuple') {
    return `${node.type}:${Boolean(node.nullable)}:[${(node.items ?? []).map(schemaDedupKey).join(',')}]`
  }
  if (node.type === 'enum') {
    return `enum:${Boolean(node.nullable)}:${JSON.stringify(node.enumValues ?? node.namedEnumValues ?? [])}`
  }
  if (node.type === 'union' || node.type === 'intersection' || node.type === 'not') {
    return `${node.type}:${Boolean(node.nullable)}:(${(node.members ?? []).map(schemaDedupKey).join('|')})`
  }
  return `${node.type}:${Boolean(node.nullable)}`
}

function resolveUnionSegment(
  members: ReadonlyArray<ast.SchemaNode>,
  segment: string,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode | undefined {
  const nonNull = members.filter((member) => ast.ref.getSchema(member).type !== 'null')
  if (nonNull.length === 0) return undefined

  const deduped = new Map<string, ast.SchemaNode>()
  for (const member of nonNull) {
    const next = resolveSegment(member, segment, unknownType)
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

function resolveSegment(current: ast.SchemaNode, segment: string, unknownType: AdapterArazzoResolvedOptions['unknownType']): ast.SchemaNode | undefined {
  const resolved = current.type === 'ref' ? ast.ref.getSchema(current) : current

  if (resolved.type === 'array' || resolved.type === 'tuple') {
    if (!/^\d+$/.test(segment)) return undefined
    const index = Number(segment)
    return resolved.type === 'tuple' ? (resolved.items?.[index] ?? resolved.rest) : resolved.items?.[0]
  }

  if (resolved.type === 'union') {
    return resolveUnionSegment(resolved.members ?? [], segment, unknownType)
  }

  const matches = ast.schema.findProperties({ node: resolved, propertyName: segment })
  return matches[0]?.schema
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
    current = resolveSegment(current, unescapePointerToken(rawSeg), unknownType)
  }

  return current ? inlineResolvedSchema(current, unknownType) : createUnknownNode(unknownType)
}

function walkDotPath(
  root: ast.SchemaNode | undefined,
  segments: ReadonlyArray<string>,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode {
  let current = root
  for (const seg of segments) {
    if (!current || !seg) return createUnknownNode(unknownType)
    current = resolveSegment(current, seg, unknownType)
  }
  return current ? inlineResolvedSchema(current, unknownType) : createUnknownNode(unknownType)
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
function pickSuccessResponse(op: ast.OperationNode): ast.ResponseNode | undefined {
  const candidates = op.responses.filter((res) => res.statusCode.startsWith('2'))
  const preferredOrder = [
    ...candidates.filter((res) => res.statusCode === '200' || res.statusCode === '201'),
    ...candidates.filter((res) => res.statusCode !== '200' && res.statusCode !== '201'),
  ]
  return preferredOrder.find(hasBodyContent) ?? preferredOrder[0]
}

/**
 * Picks the primary 2xx success response schema from an operation node (preferring JSON media types).
 */
function pickSuccessResponseSchema(op: ast.OperationNode): ast.SchemaNode | undefined {
  const res = pickSuccessResponse(op)
  return res ? findPreferredContent(res) : undefined
}

function inferResponseHeader(
  headerExpr: string,
  currentOp: ast.OperationNode | undefined,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode {
  const headerName = headerExpr.toLowerCase()
  const successRes = currentOp ? pickSuccessResponse(currentOp) : undefined
  const headerParam = successRes?.headers?.find((header) => header.name.toLowerCase() === headerName)
  return headerParam ? inlineResolvedSchema(headerParam.schema, unknownType) : ast.factory.createSchema({ type: 'string', primitive: 'string' })
}

function inferStepOutputRef(
  expr: string,
  stepOutputMap: Map<string, Map<string, ast.SchemaNode>>,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode {
  const [stepId, section, outKey, ...rest] = expr.slice('$steps.'.length).split('.')
  const stepOut = stepId && section === 'outputs' && outKey ? stepOutputMap.get(stepId)?.get(outKey) : undefined
  if (!stepOut) return createUnknownNode(unknownType)
  return rest.length > 0 ? walkDotPath(stepOut, rest, unknownType) : inlineResolvedSchema(stepOut, unknownType)
}

function inferSubWorkflowOutputRef(
  expr: string,
  currentSubWfOutputs: Map<string, ast.SchemaNode> | undefined,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode {
  const [outKey, ...rest] = expr.slice('$outputs.'.length).split('.').filter(Boolean)
  const found = outKey ? currentSubWfOutputs?.get(outKey) : undefined
  if (!found) return createUnknownNode(unknownType)
  return rest.length > 0 ? walkDotPath(found, rest, unknownType) : inlineResolvedSchema(found, unknownType)
}

function inferResponseBodyExpr(
  clean: string,
  currentOp: ast.OperationNode | undefined,
  unknownType: AdapterArazzoResolvedOptions['unknownType'],
): ast.SchemaNode {
  const bodySchema = currentOp ? pickSuccessResponseSchema(currentOp) : undefined
  if (clean === '$response.body' || clean === '$response.body#') {
    return bodySchema ? inlineResolvedSchema(bodySchema, unknownType) : createUnknownNode(unknownType)
  }
  if (clean.startsWith('$response.body#/')) {
    return walkSchemaPointer(bodySchema, clean.slice('$response.body'.length), unknownType)
  }
  return walkDotPath(bodySchema, clean.slice('$response.body.'.length).split('.').filter(Boolean), unknownType)
}

/**
 * Statically infers the AST schema of an Arazzo 1.x runtime expression.
 */
export function inferExprSchema({
  expr,
  stepOutputMap,
  currentOp,
  currentSubWfOutputs,
  inputSchema,
  unknownType = 'unknown',
}: {
  expr: string
  stepOutputMap: Map<string, Map<string, ast.SchemaNode>>
  currentOp?: ast.OperationNode
  currentSubWfOutputs?: Map<string, ast.SchemaNode>
  inputSchema?: ast.SchemaNode
  unknownType?: AdapterArazzoResolvedOptions['unknownType']
}): ast.SchemaNode {
  const clean = expr.trim()
  const wrapped = /^\{(\$[^}]+)\}$/.exec(clean)
  if (wrapped?.[1] && !wrapped[1].includes('{')) {
    return inferExprSchema({ expr: wrapped[1], stepOutputMap, currentOp, currentSubWfOutputs, inputSchema, unknownType })
  }

  if (clean.includes('{') && clean.includes('}')) {
    return ast.factory.createSchema({ type: 'string', primitive: 'string' })
  }
  if (clean === '$statusCode') {
    return ast.factory.createSchema({ type: 'integer', primitive: 'integer' })
  }
  if (clean.startsWith('$response.header.')) {
    return inferResponseHeader(clean.slice('$response.header.'.length), currentOp, unknownType)
  }
  if (clean === '$response.body' || clean === '$response.body#' || clean.startsWith('$response.body#/') || clean.startsWith('$response.body.')) {
    return inferResponseBodyExpr(clean, currentOp, unknownType)
  }
  if (clean.startsWith('$inputs.')) {
    const segments = clean.slice('$inputs.'.length).split('.').filter(Boolean)
    return walkDotPath(inputSchema, segments, unknownType)
  }
  if (clean.startsWith('$outputs.')) {
    return inferSubWorkflowOutputRef(clean, currentSubWfOutputs, unknownType)
  }
  if (clean.startsWith('$steps.')) {
    return inferStepOutputRef(clean, stepOutputMap, unknownType)
  }

  return createUnknownNode(unknownType)
}
