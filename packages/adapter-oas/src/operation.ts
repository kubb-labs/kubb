import { escapePointerToken } from '@internals/utils'
import type { OpenAPIV3_1 } from 'openapi-types'
import { pascalCase } from '@kubb/core'
import { ast, Diagnostics, macroEnumName, Url } from '@kubb/kit'
import { SUPPORTED_METHODS } from './constants.ts'
import type { ParseFn } from './emit/parseSchema.ts'
import { collectSiblingProperties } from './emit/converters/composition.ts'
import { getItemSchema, getItemShape, isEventStream, isStream } from './model/mediaType.ts'
import { toAuthRequirements } from './model/security.ts'
import { toInputServers } from './model/server.ts'
import { getBinaryFallbackSchema, getExternalDocs, isReference, pickExtensions, pickStrings } from './oas.ts'
import { scanSchema } from './schemaDiagnostics.ts'
import type { Refs } from './refs.ts'
import type {
  ContentType,
  Document,
  EncodingObject,
  ExampleObject,
  MediaTypeObject,
  OperationObject,
  ParameterObject,
  PathItemObject,
  ReferenceObject,
  ResponseObject,
  SchemaObject,
} from './types.ts'
import type { ParserOptions } from './parserOptions.ts'

/**
 * A single OpenAPI operation: its path, method, raw operation object and resolved path item.
 */
export type Operation = {
  path: string
  method: string
  schema: OperationObject
  pathItem: PathItemObject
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
 * Returns the operation's JSON pointer, under `additionalOperations` for an OpenAPI 3.2 method outside the fixed fields.
 */
function getOperationPointer({ path, method }: Pick<Operation, 'path' | 'method'>): string {
  const pathPointer = `#/paths/${escapePointerToken(path)}`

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

  const pathPointer = `#/paths/${escapePointerToken(operation.path)}`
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

const PARAMETER_STYLES = new Set(['matrix', 'label', 'form', 'simple', 'spaceDelimited', 'pipeDelimited', 'deepObject', 'cookie'])

function pickStyleFields({ style, explode, allowReserved }: { style?: string; explode?: boolean; allowReserved?: boolean }): {
  style?: ast.ParameterStyle
  explode?: boolean
  allowReserved?: boolean
} {
  return {
    ...(style !== undefined && PARAMETER_STYLES.has(style) ? { style: style as ast.ParameterStyle } : {}),
    ...(explode !== undefined ? { explode } : {}),
    ...(allowReserved !== undefined ? { allowReserved } : {}),
  }
}

function getEncodingFields({
  encoding,
  prefixEncoding,
  itemEncoding,
}: Pick<EncodingObject, 'encoding' | 'prefixEncoding' | 'itemEncoding'>): Pick<ast.EncodingNode, 'encoding' | 'prefixEncoding' | 'itemEncoding'> {
  const entries = Object.entries(encoding ?? {}).flatMap(([property, entry]) => {
    const node = toEncodingNode(entry)
    return Object.keys(node).length ? [[property, node] as const] : []
  })
  const item = itemEncoding && toEncodingNode(itemEncoding)

  return {
    ...(entries.length && { encoding: Object.fromEntries(entries) }),
    // Entries keep their position, so an empty one still stands for its part.
    ...(prefixEncoding?.length && { prefixEncoding: prefixEncoding.map(toEncodingNode) }),
    ...(item && Object.keys(item).length && { itemEncoding: item }),
  }
}

function toEncodingNode({ contentType, encoding, prefixEncoding, itemEncoding, ...rest }: EncodingObject): ast.EncodingNode {
  return {
    ...(contentType !== undefined && { contentType }),
    ...pickStyleFields(rest),
    ...getEncodingFields({ encoding, prefixEncoding, itemEncoding }),
  }
}

function getExamples({ example, examples }: { example?: unknown; examples?: Record<string, unknown> }, refs: Refs): Pick<ast.ContentNode, 'examples'> {
  const named = Object.entries(examples ?? {}).flatMap(([name, entry]) => {
    const resolved = refs.deref<ExampleObject>(entry)
    if (!resolved) return []
    const { summary, description, dataValue, value, serializedValue } = resolved
    const data = dataValue !== undefined ? dataValue : value
    return [
      {
        name,
        ...(typeof summary === 'string' && { summary }),
        ...(typeof description === 'string' && { description }),
        ...(data !== undefined && { value: data }),
        ...(typeof serializedValue === 'string' && { serializedValue }),
      },
    ]
  })
  if (named.length) return { examples: named }

  return example !== undefined ? { examples: [{ value: example }] } : {}
}

type ContentMap = Record<string, MediaTypeObject | ReferenceObject> | undefined

/**
 * Returns the media type entry for `contentType`, resolving a `$ref` into `components.mediaTypes`. `null` when absent.
 */
function getMediaType({ content, contentType, refs }: { content: ContentMap; contentType: string | undefined; refs: Refs }): MediaTypeObject | null {
  return contentType ? refs.deref<MediaTypeObject>(content?.[contentType]) : null
}

/**
 * Returns the schema for one media type of a `content` map, with the binary fallback for an emptied non-JSON
 * entry. For a stream this is the item schema, so `schema: string` next to `itemSchema` types one item.
 */
type BodySchemaContext = {
  content: ContentMap
  contentType: string | undefined
  refs: Refs
  document: Document
}

// The body schema as the spec writes it, before its `$ref` is resolved.
function getDeclaredBodySchema({ content, contentType, refs, document }: BodySchemaContext): SchemaObject | null {
  const entry = getMediaType({ content, contentType, refs })
  if (!contentType || !entry) return null

  const schema = getItemSchema({ contentType, mediaType: entry, refs, document }) ?? entry.schema
  // A declared `itemSchema`, even an empty one, is a schema of its own and not an emptied binary entry.
  const binary = entry.itemSchema ? undefined : getBinaryFallbackSchema(contentType, schema)
  return binary ?? (schema as SchemaObject | undefined) ?? null
}

function getBodySchema({ declared, refs }: { declared: SchemaObject | null; refs: Refs }): SchemaObject | null {
  return declared ? refs.derefKeepingRef(declared) : null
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

/** The `stream` field of a content node, set when the media type is a stream. `node` is the parsed item schema. */
function getStreamField({
  contentType,
  mediaType,
  refs,
  document,
  node,
}: {
  contentType: string
  mediaType: MediaTypeObject | null
  refs: Refs
  document: Document
  node: ast.SchemaNode
}): Pick<ast.ContentNode, 'stream'> {
  if (!isStream(contentType, mediaType)) return {}
  const raw = getItemSchema({ contentType, mediaType, refs, document })

  return {
    stream: {
      ...(raw ? { schema: node } : {}),
      ...(raw && isEventStream(contentType) ? { shape: getItemShape(raw, refs) } : {}),
    },
  }
}

/** The media type keyword the body schema was read from, for the diagnostic pointer. */
function schemaKeyword(mediaType: MediaTypeObject | null): 'itemSchema' | 'schema' {
  return mediaType?.itemSchema ? 'itemSchema' : 'schema'
}

/** Pointer of a media type entry, following a `$ref` into `components.mediaTypes` so a diagnostic lands on the source. */
function mediaTypePointer(content: ContentMap, contentType: string, fallback: string): string {
  const entry = content?.[contentType]
  return isReference(entry) ? entry.$ref : fallback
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

    const item = pathItem as unknown as Record<string, unknown>
    for (const method of Object.keys(item)) {
      if (!SUPPORTED_METHODS.has(method)) {
        continue
      }
      const schema = item[method]
      if (!schema || typeof schema !== 'object') {
        continue
      }
      operations.push({ path, method, schema: schema as OperationObject, pathItem })
    }
    for (const [method, schema] of Object.entries(pathItem.additionalOperations ?? {})) {
      // The spec forbids a fixed method here; such an entry would also take the fixed operation's pointer.
      if (schema && typeof schema === 'object' && !SUPPORTED_METHODS.has(method.toLowerCase())) {
        operations.push({ path, method, schema, pathItem })
      }
    }
  }

  return withUniqueOperationIds(operations)
}

// Names come from `pascalCase(operationId)`, so `getPets_2` and `getPets2` would clash too.
function suffixed(id: string, taken: Set<string>, counts: Map<string, number>): string {
  const count = (counts.get(id) ?? 1) + 1
  counts.set(id, count)
  const candidate = `${id}_${count}`
  return taken.has(pascalCase(candidate)) ? suffixed(id, taken, counts) : candidate
}

// Two operations with one id would share every generated name and file.
function withUniqueOperationIds(operations: Array<Operation>): Array<Operation> {
  // Declared ids are reserved first, so a suffix never takes an id a later operation declares.
  const taken = new Set(
    operations.flatMap(({ schema }) => (typeof schema.operationId === 'string' && schema.operationId ? [pascalCase(schema.operationId)] : [])),
  )
  const claimed = new Set<string>()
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
      message: `operationId "${operationId}" of ${operation.method.toUpperCase()} ${operation.path} is already used, so it is renamed to "${unique}".`,
      help: 'Give each operation its own `operationId`.',
      location: { kind: 'operation', pointer: getOperationPointer(operation) },
    })

    return { ...operation, schema: { ...operation.schema, operationId: unique } }
  })
}

type ReadWriteFlag = 'readOnly' | 'writeOnly'

// Reads the properties of the schema, its `$ref` target, the keywords next to that `$ref`, and its `allOf` members.
function collectPropertyKeysByFlag({ schema, flag, refs }: { schema: SchemaObject | null; flag: ReadWriteFlag; refs: Refs }): Array<string> | null {
  if (!schema) return null

  const { $ref, ...siblings } = schema
  const members: Array<SchemaObject | ReferenceObject> = $ref ? [{ $ref }, siblings] : [schema]
  const keys = Object.entries(collectSiblingProperties(members, refs)).flatMap(([key, prop]) => (hasFlag({ prop, flag, refs }) ? [key] : []))
  return keys.length ? keys : null
}

// The flag counts next to a property `$ref` and on its target.
function hasFlag({ prop, flag, refs }: { prop: unknown; flag: ReadWriteFlag; refs: Refs }): boolean {
  if (!prop || typeof prop !== 'object') return false
  if ((prop as Record<string, unknown>)[flag]) return true
  const target = isReference(prop) ? refs.resolve<SchemaObject>(prop.$ref, { report: false }) : null
  return !!target && typeof target === 'object' && !!target[flag]
}

/** Converts one parameter into a `ParameterNode`, naming an inline schema after the operation and the parameter. */
function parseParameter({
  param,
  pointer,
  parentName,
  options,
  parseSchema,
  refs,
}: Pick<OperationParseContext, 'options' | 'parseSchema' | 'refs'> & { param: ParameterObject; pointer: string; parentName?: string }): ast.ParameterNode {
  const schemaName = parentName && param.name ? pascalCase(`${parentName} ${param.name}`) : undefined
  // A parameter defines either `schema` or `content`, and `content` holds exactly one media type.
  const contentType = param.schema ? undefined : Object.keys(param.content ?? {})[0]
  const mediaType = getMediaType({ content: param.content, contentType, refs })
  const rawSchema = param.schema ?? mediaType?.schema
  const parsed: ast.SchemaNode = rawSchema
    ? parseSchema({ schema: rawSchema as SchemaObject, name: schemaName })
    : ast.factory.createSchema({ type: options.unknownType })
  // An inline enum gets `enumSuffix`, the same as an inline enum on an object property.
  const schema =
    parentName && param.name
      ? ast.macro.apply(parsed, [macroEnumName({ parentName, propName: param.name, enumSuffix: options.enumSuffix })], { depth: 'shallow' })
      : parsed
  if (rawSchema) scanSchema(schema, contentType ? `${pointer}/content/${escapePointerToken(contentType)}/schema` : `${pointer}/schema`)
  return ast.factory.createParameter({
    pointer,
    name: param.name,
    in: param.in,
    schema: {
      ...schema,
      description: param.description ?? schema.description,
    },
    required: param.required ?? false,
    ...pickStyleFields(param),
    ...(contentType !== undefined ? { contentType } : {}),
    ...(mediaType?.encoding && { encoding: getEncodingFields({ encoding: mediaType.encoding }).encoding }),
    ...getExamples(mediaType ?? param, refs),
    ...(param.deprecated && { deprecated: true }),
    ...(param.allowEmptyValue && { allowEmptyValue: true }),
    extensions: pickExtensions(param),
  })
}

// A form-encoded OpenAPI 3.2 `querystring` object becomes one query parameter per property; another content type stays whole.
function spreadQuerystring(param: ast.ParameterNode): Array<ast.ParameterNode> {
  if (param.in !== 'querystring') return [param]
  const schema = ast.ref.getSchema(param.schema)
  const formEncoded = !param.contentType || ast.mediaType.getBase(param.contentType) === 'application/x-www-form-urlencoded'
  if (schema.type !== 'object' || !formEncoded) return [param]
  return schema.properties.map((property) => {
    const { style, explode, allowReserved } = param.encoding?.[property.name] ?? {}
    return ast.factory.createParameter({
      ...(param.pointer ? { pointer: param.pointer } : {}),
      name: property.name,
      in: 'query',
      schema: property.schema,
      required: param.required && property.required,
      ...(style !== undefined && { style }),
      ...(explode !== undefined && { explode }),
      ...(allowReserved !== undefined && { allowReserved }),
      ...(param.extensions && { extensions: param.extensions }),
    })
  })
}

/**
 * Converts an OAS `Operation` into an `OperationNode`.
 */
export function parseOperation({ operation, ...ctx }: OperationParseContext & { operation: Operation }): ast.OperationNode {
  const { document, refs, contentType, options, parseSchema } = ctx
  const operationId = getOperationId(operation)
  const operationName = operationId ? pascalCase(operationId) : undefined
  const pointer = getOperationPointer(operation)
  const parameters = getParameters({ operation, refs })
    .map((entry) => parseParameter({ options, parseSchema, refs, ...entry, parentName: operationName }))
    .flatMap(spreadQuerystring)

  // A configured contentType restricts the body to that one media type; otherwise every declared one is kept.
  const body = getRequestBody({ operation, refs })
  const bodyRequired = body?.required === true
  const requestBodyName = operationName ? `${operationName}Request` : undefined
  const requestContentTypes = contentType ? [contentType] : Object.keys(body?.content ?? {})

  const content = requestContentTypes.flatMap((ct) => {
    const declared = getDeclaredBodySchema({ content: body?.content, contentType: ct, refs, document })
    const schema = getBodySchema({ declared, refs })
    if (!schema) return []
    const mediaType = getMediaType({ content: body?.content, contentType: ct, refs })
    const node = ast.schema.applyOptionality(parseSchema({ schema, name: requestBodyName }), bodyRequired)
    scanSchema(node, `${mediaTypePointer(body?.content, ct, `${pointer}/requestBody/content/${escapePointerToken(ct)}`)}/${schemaKeyword(mediaType)}`)
    return [
      ast.factory.createContent({
        contentType: ct,
        schema: node,
        keysToOmit: collectPropertyKeysByFlag({ schema: declared, flag: 'readOnly', refs }),
        ...(mediaType && getEncodingFields(mediaType)),
        ...(mediaType && getExamples(mediaType, refs)),
        ...getStreamField({ contentType: ct, mediaType, refs, document, node }),
        extensions: pickExtensions(mediaType),
      }),
    ]
  })

  const requestBody =
    content.length > 0 || body?.description
      ? {
          pointer: `${pointer}/requestBody`,
          description: body?.description,
          required: bodyRequired || undefined,
          content: content.length > 0 ? content : undefined,
          extensions: pickExtensions(body),
        }
      : undefined

  const responses = getResponseStatusCodes(operation).map((key) => {
    const response = getResponseByStatusCode({ operation, refs, statusCode: key })
    // A range such as `2XX` is written `2xx`. Pointers keep the key as the document spells it.
    const statusCode = key.toLowerCase() as ast.StatusCode
    // `Status<code>` keeps nested enum names clear of a component schema named `<operation><statusCode>`.
    const responseName = operationName ? `${operationName}Status${statusCode}` : undefined

    const parseEntrySchema = (ct?: string) => {
      const declared = getDeclaredBodySchema({ content: response?.content, contentType: ct, refs, document })
      const raw = getBodySchema({ declared, refs })
      const mediaType = getMediaType({ content: response?.content, contentType: ct, refs })
      const node =
        raw && Object.keys(raw).length > 0 ? parseSchema({ schema: raw, name: responseName }) : ast.factory.createSchema({ type: options.emptySchemaType })
      if (raw && ct) {
        const base = mediaTypePointer(response?.content, ct, `${pointer}/responses/${key}/content/${escapePointerToken(ct)}`)
        scanSchema(node, `${base}/${schemaKeyword(mediaType)}`)
      }
      return {
        schema: node,
        keysToOmit: collectPropertyKeysByFlag({ schema: declared, flag: 'writeOnly', refs }),
        ...(mediaType && getEncodingFields(mediaType)),
        ...(mediaType && getExamples(mediaType, refs)),
        ...(ct ? getStreamField({ contentType: ct, mediaType, refs, document, node }) : {}),
        extensions: pickExtensions(mediaType),
      }
    }

    const declaredContentTypes = Object.keys(response?.content ?? {})
    // The adapter `contentType` only narrows a response that has a body.
    const responseContentTypes = contentType && declaredContentTypes.length ? [contentType] : declaredContentTypes
    const responseContent = responseContentTypes.map((ct) => ast.factory.createContent({ contentType: ct, ...parseEntrySchema(ct) }))

    // A body-less response keeps one fallback entry so it still resolves to a (void/any) schema.
    // Its empty `contentType` says there is no body, so plugins do not read a `text/*` request type as a `string` response.
    if (responseContent.length === 0) {
      responseContent.push(ast.factory.createContent({ contentType: '', ...parseEntrySchema(contentType) }))
    }

    const responsePointer = `${pointer}/responses/${key}`
    // The spec ignores a `Content-Type` header, since `content` already names the media type.
    const headers = Object.entries(response?.headers ?? {}).flatMap(([name, value]) => {
      const header = name.toLowerCase() === 'content-type' ? null : refs.deref<OpenAPIV3_1.HeaderObject>(value)
      if (!header) return []
      const param: ParameterObject = { ...header, name, in: 'header' }
      return [
        parseParameter({ param, pointer: `${responsePointer}/headers/${escapePointerToken(name)}`, parentName: responseName, options, parseSchema, refs }),
      ]
    })
    const links = getLinks(response?.links, refs)

    return ast.factory.createResponse({
      pointer: responsePointer,
      statusCode,
      summary: response?.summary,
      description: response?.description,
      content: responseContent,
      ...(headers.length && { headers }),
      ...(links && { links }),
      extensions: pickExtensions(response),
    })
  })

  const pickDoc = (key: 'summary' | 'description'): string | undefined => {
    const own = operation.schema[key]
    if (typeof own === 'string') return own
    const fallback = (operation.pathItem as Record<string, unknown>)[key]
    return typeof fallback === 'string' ? fallback : undefined
  }

  // An empty operation `servers` list overrides nothing, so the path item's servers still apply.
  const servers = operation.schema.servers?.length ? operation.schema.servers : operation.pathItem.servers
  const auth = toAuthRequirements(operation.schema.security ?? document.security, document)

  return ast.factory.createOperation({
    pointer,
    operationId,
    protocol: 'http',
    // An `additionalOperations` key is sent with its own capitalization, so only the fixed lowercase fields are uppercased.
    method: (SUPPORTED_METHODS.has(operation.method) ? operation.method.toUpperCase() : operation.method) as ast.HttpMethod,
    path: operation.path,
    tags: Array.isArray(operation.schema.tags) ? operation.schema.tags.map(String) : [],
    summary: pickDoc('summary') || undefined,
    description: pickDoc('description') || undefined,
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
