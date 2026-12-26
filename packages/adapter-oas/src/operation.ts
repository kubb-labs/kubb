import { escapePointerToken } from '@internals/utils'
import type { OpenAPIV3_1 } from 'openapi-types'
import { pascalCase } from '@kubb/core'
import { ast, Diagnostics, Url } from '@kubb/kit'
import { SUPPORTED_METHODS } from './constants.ts'
import type { ParseFn } from './emit/parseSchema.ts'
import { parseContentEntry } from './model/content.ts'
import { parseParameter, spreadQuerystring } from './model/parameters.ts'
import { toAuthRequirements } from './model/security.ts'
import { toInputServers } from './model/server.ts'
import { getExternalDocs, isReference, pickExtensions, pickStrings } from './oas.ts'
import type { Refs } from './refs.ts'
import type { ContentType, Document, OperationObject, ParameterObject, PathItemObject, ReferenceObject, ResponseObject } from './types.ts'
import type { ParserOptions } from './parserOptions.ts'

/**
 * A single OpenAPI operation: its path, method, raw operation object and resolved path item.
 */
export type Operation = {
  path: string
  method: string
  schema: OperationObject
  pathItem: PathItemObject
  /**
   * JSON pointer of the path item, for one outside `paths`. Defaults to `#/paths/<path>`.
   */
  pathPointer?: string
}

/**
 * A webhook or callback operation: its name, and for a callback the operation that defines it. `path` holds
 * the callback's URL expression, or the webhook's name.
 */
export type Webhook = Operation & {
  name: string
  pathPointer: string
  address?: string
  callback?: NonNullable<ast.OperationNode['callback']>
}

export type OperationContext = {
  operation: Operation
  refs: Refs
}

/** What `parseOperation` needs beyond the operation. */
export type OperationParseContext = {
  document: Document
  refs: Refs
  contentType?: ContentType
  options: ParserOptions
  parseSchema: ParseFn
}

function slugify(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Returns the JSON pointer of the path item that holds the operation: one under `paths`, or the webhook or callback it came from.
 */
function getPathPointer({ path, pathPointer }: Pick<Operation, 'path' | 'pathPointer'>): string {
  return pathPointer ?? `#/paths/${escapePointerToken(path)}`
}

/**
 * Returns the operation's JSON pointer, under `additionalOperations` for an OpenAPI 3.2 method outside the fixed fields.
 */
function getOperationPointer({ method, ...operation }: Pick<Operation, 'path' | 'method' | 'pathPointer'>): string {
  const pathPointer = getPathPointer(operation)

  return SUPPORTED_METHODS.has(method.toLowerCase())
    ? `${pathPointer}/${method.toLowerCase()}`
    : `${pathPointer}/additionalOperations/${escapePointerToken(method)}`
}

/**
 * Returns the operation's `operationId`, falling back to `<method>_<slugified-path>` when absent.
 */
export function getOperationId({ path, method, schema }: Operation): string {
  const { operationId } = schema
  if (typeof operationId === 'string' && operationId.length > 0) {
    return operationId
  }

  return `${method}_${slugify(path).toLowerCase()}`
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
 * Returns the response object for a status code, resolving a `$ref` through `refs`. `null` when absent.
 */
function getResponseByStatusCode({ operation, refs, statusCode }: OperationContext & { statusCode: string | number }): ResponseObject | null {
  const responses = operation.schema.responses as Record<string, ResponseObject | ReferenceObject> | undefined
  if (!responses || isReference(responses)) {
    return null
  }

  return refs.deref<ResponseObject>(responses[statusCode])
}

/**
 * Resolves the operation's request body, dereferencing a `$ref` through `refs`. Returns `null`
 * when the operation has no request body or it cannot be resolved.
 */
function getRequestBody({ operation, refs }: OperationContext): OpenAPIV3_1.RequestBodyObject | null {
  return refs.deref<OpenAPIV3_1.RequestBodyObject>(operation.schema.requestBody)
}

/** Merges path-level and operation-level parameters; operation-level wins per `in:name`. */
export function getParameters({ operation, refs }: OperationContext): Array<{ param: ParameterObject; pointer: string }> {
  // Each parameter keeps the pointer of the entry that declares it, on the path item or the operation.
  const resolveParams = (params: Array<unknown>, pointer: string) =>
    params.flatMap((entry, index) => {
      const param = refs.derefKeepingRef(entry)
      return param && typeof param === 'object' && 'in' in param && 'name' in param
        ? [{ param: param as ParameterObject, pointer: `${pointer}/parameters/${index}` }]
        : []
    })

  const pathPointer = getPathPointer(operation)
  const operationParams = resolveParams(operation.schema?.parameters || [], getOperationPointer(operation))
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

/**
 * Builds an `Operation` for every supported HTTP method and every OpenAPI 3.2 `additionalOperations` entry on
 * every path, in document order. `x-` path keys and unresolvable path-item `$ref`s are skipped.
 */
export function getOperations(document: Document, refs: Refs): Array<Operation> {
  const operations: Array<Operation> = []
  const paths = document.paths
  if (!paths) {
    return operations
  }

  for (const path of Object.keys(paths)) {
    if (path.startsWith('x-')) {
      continue
    }

    const pathItem = refs.deref<PathItemObject>(paths[path])
    if (!pathItem) {
      continue
    }

    operations.push(...getPathItemOperations({ path, pathItem }))
  }

  return withUniqueOperationIds(operations)
}

/**
 * Builds an `Operation` for every supported HTTP method and every OpenAPI 3.2 `additionalOperations` entry of one path item.
 */
function getPathItemOperations<T extends Omit<Operation, 'method' | 'schema'>>(base: T): Array<T & Pick<Operation, 'method' | 'schema'>> {
  const operations: Array<T & Pick<Operation, 'method' | 'schema'>> = []
  const item = base.pathItem as unknown as Record<string, unknown>
  for (const method of Object.keys(item)) {
    if (!SUPPORTED_METHODS.has(method)) {
      continue
    }
    const schema = item[method]
    if (!schema || typeof schema !== 'object') {
      continue
    }
    operations.push({ ...base, method, schema: schema as OperationObject })
  }
  for (const [method, schema] of Object.entries(base.pathItem.additionalOperations ?? {})) {
    // The spec forbids a fixed method here; such an entry would also take the fixed operation's pointer.
    if (schema && typeof schema === 'object' && !SUPPORTED_METHODS.has(method.toLowerCase())) {
      operations.push({ ...base, method, schema })
    }
  }
  return operations
}

function withFallbackId(webhook: Webhook, fallback: string): Webhook {
  return typeof webhook.schema.operationId === 'string' && webhook.schema.operationId
    ? webhook
    : { ...webhook, schema: { ...webhook.schema, operationId: fallback } }
}

/**
 * The entries of an object that hold a path item, each resolved through its `$ref`. Non-objects are left out.
 * `named` is for a map keyed by a name the author chose, where `x-pet` is a valid entry. Without it, `x-*` keys
 * are the extensions of the object and are left out.
 */
function getPathItems(value: unknown, refs: Refs, { named = false }: { named?: boolean } = {}): Array<[key: string, pathItem: PathItemObject]> {
  return Object.entries((value ?? {}) as Record<string, unknown>).flatMap(([key, item]) => {
    if (!item || typeof item !== 'object' || (!named && key.startsWith('x-'))) return []
    const pathItem = refs.deref<PathItemObject>(item)
    return pathItem ? [[key, pathItem] as [string, PathItemObject]] : []
  })
}

/** A `Webhook` for every callback of one operation, named `<operationId>_<name>_<method>` without an `operationId`. */
function getCallbacks(operation: Operation, refs: Refs): Array<Webhook> {
  const operationId = getOperationId(operation)
  const callbacksPointer = `${getOperationPointer(operation)}/callbacks`

  // A callback is an object of path items keyed by a runtime expression, so it resolves like a path item does.
  return getPathItems(operation.schema.callbacks, refs, { named: true }).flatMap(([name, callback]) =>
    getPathItems(callback, refs).flatMap(([expression, pathItem]) =>
      getPathItemOperations({
        name,
        path: expression,
        pathItem,
        pathPointer: `${callbacksPointer}/${escapePointerToken(name)}/${escapePointerToken(expression)}`,
        address: expression,
        callback: { operationId },
      }).map((webhook) => withFallbackId(webhook, `${operationId}_${slugify(name)}_${webhook.method}`)),
    ),
  )
}

/**
 * Builds a `Webhook` for every operation under the document's `webhooks`, then for every callback of `operations`,
 * in document order. A webhook without an `operationId` is named `<method>_<name>`, and a callback
 * `<operationId>_<name>_<method>` after the operation that defines it. An id an operation or an earlier entry
 * already uses gets a suffix.
 */
export function getWebhooks({ document, refs, operations }: { document: Document; refs: Refs; operations: Array<Operation> }): Array<Webhook> {
  const webhooks = getPathItems(document.webhooks, refs, { named: true }).flatMap(([name, pathItem]) =>
    getPathItemOperations({ name, path: name, pathItem, pathPointer: `#/webhooks/${escapePointerToken(name)}` }).map((webhook) =>
      withFallbackId(webhook, `${webhook.method}_${slugify(name)}`),
    ),
  )
  const callbacks = operations.flatMap((operation) => getCallbacks(operation, refs))

  return withUniqueOperationIds([...webhooks, ...callbacks], operations.map(getOperationId))
}

function getLabel(operation: Operation | Webhook): string {
  const method = operation.method.toUpperCase()
  if (!('name' in operation)) return `${method} ${operation.path}`
  return operation.callback ? `callback "${operation.name}" (${method} ${operation.path})` : `webhook "${operation.name}" (${method})`
}

// Names come from `pascalCase(operationId)`, so `getPets_2` and `getPets2` would clash too.
function suffixed(id: string, taken: Set<string>, counts: Map<string, number>): string {
  const count = (counts.get(id) ?? 1) + 1
  counts.set(id, count)
  const candidate = `${id}_${count}`
  return taken.has(pascalCase(candidate)) ? suffixed(id, taken, counts) : candidate
}

// Two operations with one id would share every generated name and file.
// `reserved` holds the ids of operations named earlier, such as the `paths` operations before the webhooks.
function withUniqueOperationIds<T extends Operation>(operations: Array<T>, reserved: Array<string> = []): Array<T> {
  const claimed = new Set(reserved.map((id) => pascalCase(id)))
  // Declared ids are reserved first, so a suffix never takes an id a later operation declares.
  const taken = new Set([
    ...claimed,
    ...operations.flatMap(({ schema }) => (typeof schema.operationId === 'string' && schema.operationId ? [pascalCase(schema.operationId)] : [])),
  ])
  const counts = new Map<string, number>()

  return operations.map((operation) => {
    const operationId = getOperationId(operation)
    const name = pascalCase(operationId)
    if (!claimed.has(name)) {
      claimed.add(name)
      taken.add(name)
      return operation
    }

    const unique = suffixed(operationId, taken, counts)
    taken.add(pascalCase(unique))
    claimed.add(pascalCase(unique))
    Diagnostics.report({
      code: Diagnostics.code.duplicateOperationId,
      severity: 'warning',
      message: `operationId "${operationId}" of ${getLabel(operation)} is already used, so it is renamed to "${unique}".`,
      help: 'Give each operation its own `operationId`.',
      location: { kind: 'operation', pointer: getOperationPointer(operation) },
    })

    return { ...operation, schema: { ...operation.schema, operationId: unique } }
  })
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
      parse: (schema) => (schema ? ast.schema.applyOptionality(parseSchema({ schema, name: requestBodyName }), bodyRequired) : null),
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
}: Pick<ResponseContext, 'ctx'> & { response: ResponseObject | null; responsePointer: string; responseName: string | undefined }): Array<ast.ParameterNode> {
  return Object.entries(response?.headers ?? {}).flatMap(([name, value]) => {
    const header = name.toLowerCase() === 'content-type' ? null : refs.deref<OpenAPIV3_1.HeaderObject>(value)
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
        schema && Object.keys(schema).length > 0 ? parseSchema({ schema, name: responseName }) : ast.factory.createSchema({ type: options.emptySchemaType }),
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

// The fields an operation and a webhook share.
function parseOperationFields({ operation, ...ctx }: OperationParseContext & { operation: Operation }) {
  const { refs, options, parseSchema } = ctx
  const operationId = getOperationId(operation)
  const operationName = operationId ? pascalCase(operationId) : undefined
  const pointer = getOperationPointer(operation)
  const parameters = getParameters({ operation, refs })
    .map((entry) => parseParameter({ options, parseSchema, refs, ...entry, parentName: operationName }))
    .flatMap(spreadQuerystring)

  const requestBody = parseRequestBody({ operation, operationName, pointer, ctx })
  const responses = getResponseStatusCodes(operation).map((key) => parseResponse({ operation, key, operationName, pointer, ctx }))

  return {
    pointer,
    operationId,
    // An `additionalOperations` key is sent with its own capitalization, so only the fixed lowercase fields are uppercased.
    method: (SUPPORTED_METHODS.has(operation.method) ? operation.method.toUpperCase() : operation.method) as ast.HttpMethod,
    tags: Array.isArray(operation.schema.tags) ? operation.schema.tags.map(String) : [],
    summary: pickDoc({ operation, key: 'summary' }) || undefined,
    description: pickDoc({ operation, key: 'description' }) || undefined,
    deprecated: operation.schema.deprecated || undefined,
    externalDocs: getExternalDocs(operation.schema.externalDocs),
    parameters,
    requestBody,
    responses,
    extensions: pickExtensions(operation.schema),
  }
}

/**
 * Converts an OAS `Operation` into an `OperationNode`.
 */
export function parseOperation({ operation, ...ctx }: OperationParseContext & { operation: Operation }): ast.OperationNode {
  const { document } = ctx
  // An empty operation `servers` list overrides nothing, so the path item's servers still apply.
  const servers = operation.schema.servers?.length ? operation.schema.servers : operation.pathItem.servers
  const auth = toAuthRequirements(operation.schema.security ?? document.security, document)

  return ast.factory.createOperation({
    ...parseOperationFields({ operation, ...ctx }),
    protocol: 'http',
    path: operation.path,
    ...(servers && { servers: toInputServers(servers) }),
    ...(auth && { auth }),
  })
}

/**
 * Converts a webhook or callback into a received `OperationNode`. Only its own `security` becomes `auth`, since the
 * document's `security` describes calls to the API, not the calls the API makes.
 */
export function parseWebhook({ webhook, ...ctx }: OperationParseContext & { webhook: Webhook }): ast.HttpReceivedOperationNode {
  const auth = toAuthRequirements(webhook.schema.security, ctx.document)

  return ast.factory.createOperation({
    ...parseOperationFields({ operation: webhook, ...ctx }),
    direction: 'receive',
    name: webhook.name,
    ...(webhook.address !== undefined && { address: webhook.address }),
    ...(webhook.callback && { callback: webhook.callback }),
    ...(auth && { auth }),
  })
}

/** Renames path parameters and their `{placeholder}` to the camelCase names from {@link Url.toParamNames}. */
export function camelCasePathParams(node: ast.OperationNode): ast.OperationNode {
  // A `matrix` value is sent as `;name=value`, so renaming would change the request.
  if (!node.path || node.parameters.some((param) => param.in === 'path' && param.style === 'matrix')) return node
  const names = Url.toParamNames(node.path)

  return {
    ...node,
    path: node.path.replace(/\{([^}]+)\}/g, (_match, name: string) => `{${names.get(name) ?? name}}`),
    parameters: node.parameters.map((param) => (param.in === 'path' && names.has(param.name) ? { ...param, name: names.get(param.name)! } : param)),
  }
}
