import { escapePointerToken, isObject, pickStrings } from '@internals/utils'
import type { OpenAPIV3_1 } from 'openapi-types'
import { pascalCase } from '@kubb/core'
import { ast } from '@kubb/kit'
import { getExternalDocs, isReference, type ParseFn, type ParserOptions, pickExtensions, type ReferenceObject, type Refs } from '@kubb/schema-json'
import { SUPPORTED_METHODS, getOperationId, getOperationPointer, type Operation } from './operations.ts'
import { parseContentEntry } from '../content/content.ts'
import { parseParameter, spreadQuerystring } from './parameters.ts'
import { toAuthRequirements } from './security.ts'
import { toInputServers } from './server.ts'
import type { ContentType, Document, ParameterObject, ResponseObject } from '../document/document.ts'

export type OperationContext = {
  operation: Operation
  refs: Refs
}

/** What `parseOperation` needs beyond the operation. */
export type OperationParseContext = {
  document: Document
  refs: Refs
  contentType?: ContentType | undefined
  options: ParserOptions
  parseSchema: ParseFn
}

/**
 * Returns the declared response status codes, skipping `x-` extensions and non-object entries.
 */
function getResponseStatusCodes({ schema }: Operation): Array<string> {
  const responses = schema.responses as Record<string, unknown> | undefined
  if (!responses || isReference(responses)) {
    return []
  }

  return Object.keys(responses).filter((key) => !key.startsWith('x-') && !!responses[key] && typeof responses[key] === 'object')
}

/**
 * Returns the response object for a status code, resolving a `$ref` through `refs`. `undefined` when absent.
 */
function getResponseByStatusCode({ operation, refs, statusCode }: OperationContext & { statusCode: string | number }): ResponseObject | undefined {
  const responses = operation.schema.responses as Record<string, ResponseObject | ReferenceObject> | undefined
  if (!responses || isReference(responses)) {
    return undefined
  }

  return refs.deref<ResponseObject>(responses[statusCode])
}

/**
 * Resolves the operation's request body, dereferencing a `$ref` through `refs`. Returns `undefined`
 * when the operation has no request body or it cannot be resolved.
 */
function getRequestBody({ operation, refs }: OperationContext): OpenAPIV3_1.RequestBodyObject | undefined {
  return refs.deref<OpenAPIV3_1.RequestBodyObject>(operation.schema.requestBody)
}

function isParameter(value: unknown): value is ParameterObject {
  return isObject(value) && 'in' in value && 'name' in value
}

/** Merges path-level and operation-level parameters; operation-level wins per `in:name`. */
export function getParameters({ operation, refs }: OperationContext): Array<{ param: ParameterObject; pointer: string }> {
  // Each parameter keeps the pointer of the entry that declares it, on the path item or the operation.
  const resolveParams = (params: Array<unknown>, pointer: string) =>
    params.flatMap((entry, index) => {
      const param = refs.derefKeepingRef(entry)
      return isParameter(param) ? [{ param, pointer: `${pointer}/parameters/${index}` }] : []
    })

  const pathPointer = `#/paths/${escapePointerToken(operation.path)}`
  const operationParams = resolveParams(operation.schema?.parameters ?? [], getOperationPointer(operation))
  const pathLevelParams = resolveParams((operation.pathItem as { parameters?: Array<unknown> }).parameters ?? [], pathPointer)

  const paramMap = new Map<string, { param: ParameterObject; pointer: string }>()
  for (const entry of [...pathLevelParams, ...operationParams]) {
    if (entry.param.name && entry.param.in) {
      paramMap.set(`${entry.param.in}:${entry.param.name}`, entry)
    }
  }

  return Array.from(paramMap.values())
}

function getLinks(links: unknown, refs: Refs): Record<string, ast.ResponseLink> | undefined {
  const entries = Object.entries(links ?? {}).flatMap(([name, value]) => {
    const link = refs.deref<OpenAPIV3_1.LinkObject>(value)
    if (!link) return []
    const server = link.server ? toInputServers([link.server])[0] : undefined
    const node: ast.ResponseLink = {
      ...pickStrings(link, ['operationId', 'operationRef', 'description']),
      ...(link.parameters && { parameters: link.parameters }),
      ...('requestBody' in link && { requestBody: link.requestBody }),
      ...(server && { server }),
    }
    return [[name, node] as const]
  })
  return entries.length ? Object.fromEntries(entries) : undefined
}

type RequestBodyContext = { operation: Operation; operationName: string | undefined; pointer: string; ctx: OperationParseContext }
type ResponseContext = RequestBodyContext & { key: string }

function parseRequestBody({ operation, operationName, pointer, ctx }: RequestBodyContext): Omit<ast.RequestBodyNode, 'kind'> | undefined {
  const { document, refs, contentType, parseSchema } = ctx
  // A configured contentType restricts the body to that one media type; otherwise every declared one is kept.
  const body = getRequestBody({ operation, refs })
  if (!body) return undefined
  const bodyRequired = body.required === true
  const requestBodyName = operationName ? `${operationName}Request` : undefined
  const requestContentTypes = contentType ? [contentType] : Object.keys(body.content ?? {})

  const content = requestContentTypes.flatMap((ct) => {
    const entry = parseContentEntry({
      content: body.content,
      contentType: ct,
      contentPointer: `${pointer}/requestBody/content`,
      omit: 'readOnly',
      refs,
      document,
      parse: (schema) => (schema === undefined ? undefined : ast.schema.applyOptionality(parseSchema({ schema, name: requestBodyName }), bodyRequired)),
    })
    return entry ? [ast.factory.createContent({ contentType: ct, ...entry })] : []
  })
  if (content.length === 0 && !body.description) return undefined

  return {
    pointer: `${pointer}/requestBody`,
    description: body.description,
    required: bodyRequired || undefined,
    content: content.length > 0 ? content : undefined,
    extensions: pickExtensions(body),
  }
}

function pickDoc({ operation, key }: { operation: Operation; key: 'summary' | 'description' }): string | undefined {
  const own = operation.schema[key]
  if (typeof own === 'string') return own
  const fallback = (operation.pathItem as Record<string, unknown>)[key]
  return typeof fallback === 'string' ? fallback : undefined
}

// The spec ignores a `Content-Type` header, since `content` already names the media type.
function parseResponseHeaders({
  response,
  responsePointer,
  responseName,
  ctx: { options, parseSchema, refs },
}: Pick<ResponseContext, 'ctx'> & {
  response: ResponseObject | undefined
  responsePointer: string
  responseName: string | undefined
}): Array<ast.ParameterNode> {
  return Object.entries(response?.headers ?? {}).flatMap(([name, value]) => {
    const header = name.toLowerCase() === 'content-type' ? undefined : refs.deref<OpenAPIV3_1.HeaderObject>(value)
    if (!header) return []
    const param: ParameterObject = { ...header, name, in: 'header' }
    return [parseParameter({ param, pointer: `${responsePointer}/headers/${escapePointerToken(name)}`, parentName: responseName, options, parseSchema, refs })]
  })
}

function parseResponse({ operation, key, operationName, pointer, ctx }: ResponseContext): ast.ResponseNode {
  const { document, refs, contentType, options, parseSchema } = ctx
  const response = getResponseByStatusCode({ operation, refs, statusCode: key })
  const { content, summary, description, links: rawLinks }: Partial<ResponseObject> = response ?? {}
  // A range such as `2XX` is written `2xx`. Pointers keep the key as the document spells it.
  const statusCode = key.toLowerCase() as ast.StatusCode
  // `Status<code>` keeps nested enum names clear of a component schema named `<operation><statusCode>`.
  const responseName = operationName ? `${operationName}Status${statusCode}` : undefined
  const responsePointer = `${pointer}/responses/${key}`

  const parseEntrySchema = (ct?: string) =>
    parseContentEntry({
      content,
      contentType: ct,
      contentPointer: `${responsePointer}/content`,
      omit: 'writeOnly',
      refs,
      document,
      parse: (schema) =>
        schema === false || (typeof schema === 'object' && Object.keys(schema).length > 0)
          ? parseSchema({ schema, name: responseName })
          : ast.factory.createSchema({ type: options.emptySchemaType }),
    })

  const declaredContentTypes = Object.keys(content ?? {})
  // The adapter `contentType` only narrows a response that has a body.
  const responseContentTypes = contentType && declaredContentTypes.length ? [contentType] : declaredContentTypes
  const responseContent = responseContentTypes.map((ct) => ast.factory.createContent({ contentType: ct, ...parseEntrySchema(ct) }))

  // A body-less response keeps one fallback entry so it still resolves to a (void/any) schema.
  // Its empty `contentType` says there is no body, so plugins do not read a `text/*` request type as a `string` response.
  if (responseContent.length === 0) {
    responseContent.push(ast.factory.createContent({ contentType: '', ...parseEntrySchema(contentType) }))
  }

  const headers = parseResponseHeaders({ response, responsePointer, responseName, ctx })
  const links = getLinks(rawLinks, refs)

  return ast.factory.createResponse({
    pointer: responsePointer,
    statusCode,
    summary,
    description,
    content: responseContent,
    ...(headers.length && { headers }),
    ...(links && { links }),
    extensions: pickExtensions(response),
  })
}

/**
 * Converts an OAS `Operation` into an `OperationNode`.
 */
export function parseOperation({ operation, ...ctx }: OperationParseContext & { operation: Operation }): ast.OperationNode {
  const { document, refs, options, parseSchema } = ctx
  const operationId = getOperationId(operation)
  const operationName = operationId ? pascalCase(operationId) : undefined
  const pointer = getOperationPointer(operation)
  const parameters = getParameters({ operation, refs })
    .map((entry) => parseParameter({ options, parseSchema, refs, ...entry, parentName: operationName }))
    .flatMap(spreadQuerystring)

  const requestBody = parseRequestBody({ operation, operationName, pointer, ctx })
  const responses = getResponseStatusCodes(operation).map((key) => parseResponse({ operation, key, operationName, pointer, ctx }))

  // An empty operation `servers` list overrides nothing, so the path item's servers still apply.
  const servers = operation.schema.servers?.length ? operation.schema.servers : operation.pathItem.servers
  const auth = toAuthRequirements(operation.schema.security ?? document.security, document)

  return ast.factory.createOperation({
    pointer,
    operationId,
    protocol: 'http',
    // An `additionalOperations` key is sent with its own capitalization, so only the fixed lowercase fields are uppercased.
    method: SUPPORTED_METHODS.has(operation.method) ? operation.method.toUpperCase() : operation.method,
    path: operation.path,
    tags: Array.isArray(operation.schema.tags) ? operation.schema.tags.map(String) : [],
    summary: pickDoc({ operation, key: 'summary' }) || undefined,
    description: pickDoc({ operation, key: 'description' }) || undefined,
    deprecated: operation.schema.deprecated || undefined,
    externalDocs: getExternalDocs(operation.schema.externalDocs),
    parameters,
    requestBody,
    responses,
    extensions: pickExtensions(operation.schema),
    ...(servers && { servers: toInputServers(servers) }),
    ...(auth && { auth }),
  })
}
