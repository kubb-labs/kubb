// Generated from schema.json by `pnpm --filter @kubb/ast generate`. Edit the schema, not this file.

/**
 * `kind` values used by AST nodes.
 *
 * @example
 * ```ts
 * const kind: NodeKind = 'Schema'
 * ```
 */
export type NodeKind =
  | 'Input'
  | 'Operation'
  | 'Operations'
  | 'Schema'
  | 'Property'
  | 'Parameter'
  | 'Response'
  | 'RequestBody'
  | 'Content'
  | 'Type'
  | 'File'
  | 'Import'
  | 'Export'
  | 'Source'
  | 'Const'
  | 'Function'
  | 'ArrowFunction'
  | 'Text'
  | 'Break'
  | 'Jsx'

/**
 * Base shape shared by all AST nodes.
 *
 * @example
 * ```ts
 * const base: BaseNode = { kind: 'Input' }
 * ```
 */
export type BaseNode = {
  /** Node discriminator. */
  kind: NodeKind
  /**
   * Where the node comes from in the input, in the form the adapter's `locate` reads. Document
   * adapters such as OpenAPI and AsyncAPI use an RFC 6901 JSON pointer, for example
   * `#/components/schemas/Pet`. Plugins can copy it to the code nodes they emit.
   */
  pointer?: string
}

/**
 * Union of all AST node types.
 *
 * This lets TypeScript narrow types in `switch (node.kind)` blocks.
 *
 * @example
 * ```ts
 * function getKind(node: Node): string {
 *   switch (node.kind) {
 *     case nodeKinds.input:
 *       return 'input'
 *     default:
 *       return 'other'
 *   }
 * }
 * ```
 */
export type Node =
  | InputNode
  | OperationNode
  | OperationsNode
  | SchemaNode
  | PropertyNode
  | ParameterNode
  | ResponseNode
  | RequestBodyNode
  | ContentNode
  | FileNode
  | ImportNode
  | ExportNode
  | SourceNode
  | ConstNode
  | TypeNode
  | FunctionNode
  | ArrowFunctionNode
  | TextNode
  | BreakNode
  | JsxNode

/** A variable declared by a server URL template. */
export type InputServerVariable = { default?: string; enum?: Array<string>; description?: string }

/** A server from the source document, with `{variable}` placeholders filled from their defaults. */
export type InputServer = {
  url: string
  name?: string
  description?: string
  /**
   * Variables of the source URL template, copied as-is. `url` already has their defaults filled in, so
   * this tells a templated server apart from a literal one. Absent when the server declares none.
   */
  variables?: Record<string, InputServerVariable>
}

export type ExternalDocs = { url: string; description?: string }

export type InputTag = {
  name: string
  summary?: string
  description?: string
  /** Name of the tag this tag nests under. `group: { type: 'tag' }` places its files in the parent's folder. */
  parent?: string
  kind?: string
  externalDocs?: ExternalDocs
}

export type OAuthFlow = { authorizationUrl?: string; deviceAuthorizationUrl?: string; tokenUrl?: string; refreshUrl?: string; scopes?: Record<string, string> }

/** How a client sends a credential, in the same shape as the `Auth` object the generated clients pass to `auth`. */
export type AuthCredential =
  | { type: 'http'; scheme: 'bearer' | 'basic' | (string & {}); bearerFormat?: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string }
  | { type: 'oauth2'; flows: Record<string, OAuthFlow>; metadataUrl?: string }
  | { type: 'openIdConnect'; url?: string }
  | { type: 'mutualTLS' }

/** One way to authenticate, keyed by `name`, which operations refer to in `auth`. */
export type AuthScheme = { name: string; description?: string; deprecated?: boolean; credential: AuthCredential }

/**
 * One way to meet an operation's auth. Every scheme in it applies together. `scopes` are the OAuth2 or OpenID
 * Connect scopes the call needs. An empty list means the call may be sent without credentials.
 */
export type AuthRequirement = Array<{ scheme: string; scopes?: Array<string> }>

/**
 * Metadata for an API document, populated by the adapter and available to every generator.
 * Every field is a plain JSON value.
 *
 * @example
 * ```ts
 * const meta: InputMeta = { title: 'Pet Store', version: '1.0.0', baseURL: 'https://api.example.com/v2' }
 * ```
 */
export type InputMeta = {
  /** API title from `info.title` in the source document. */
  title?: string
  /** API description from `info.description` in the source document. */
  description?: string
  /** API version string from `info.version` in the source document. */
  version?: string
  summary?: string
  termsOfService?: string
  contact?: { name?: string; url?: string; email?: string }
  license?: { name: string; identifier?: string; url?: string }
  externalDocs?: ExternalDocs
  /** Resolved base URL from the first matching server entry in the source document. */
  baseURL?: string | null
  /**
   * The server index the adapter was configured with. A plugin uses it to pick the server at the same position in an
   * operation's or a path's own `servers`. It counts the source document's entries, including any without a URL.
   * Absent when the adapter was given no index.
   */
  serverIndex?: number
  servers?: Array<InputServer>
  tags?: Array<InputTag>
  auth?: Array<AuthScheme>
  /** Vendor extensions (`x-*` keys) from the document root, copied as-is. Absent when the root has none. */
  extensions?: Record<string, unknown>
}

/**
 * Input AST node that contains all schemas and operations for one API document.
 * Produced by the adapter and consumed by all Kubb plugins.
 *
 * @example
 * ```ts
 * const input: InputNode = {
 *   kind: 'Input',
 *   schemas: [],
 *   operations: [],
 *   meta: {},
 * }
 * ```
 */
export type InputNode = BaseNode & {
  /** Node kind. */
  kind: 'Input'
  /** All schema nodes in the document. */
  schemas: Array<SchemaNode>
  /** All operation nodes in the document. */
  operations: Array<OperationNode>
  /** Document metadata populated by the adapter. */
  meta: InputMeta
}

/**
 * HTTP method an operation responds to. `QUERY` is the safe, idempotent method with a request body
 * from RFC 10008, declared with the `query` field of an OpenAPI 3.2 path item. Any other name is a
 * method the source declares outside this fixed set, in the capitalization it is sent with.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'TRACE' | 'QUERY' | (string & {})

/** Fields shared by every operation, regardless of transport. */
export type OperationNodeBase = BaseNode & {
  /** Node kind. */
  kind: 'Operation'
  /** Stable identifier for the operation. */
  operationId: string
  /** Group labels for the operation. */
  tags: Array<string>
  /** Short one-line operation summary. */
  summary?: string
  /** Full operation description. */
  description?: string
  /** Marks the operation as deprecated. */
  deprecated?: boolean
  externalDocs?: ExternalDocs
  /** Query, path, header, and cookie parameters for the operation. */
  parameters: Array<ParameterNode>
  /** Request body for the operation. */
  requestBody?: RequestBodyNode
  /** Operation responses. */
  responses: Array<ResponseNode>
  /** Vendor extensions (`x-*` keys) from the source operation, copied as-is. Absent when the source has none. */
  extensions?: Record<string, unknown>
  /** The operation's own `servers`, else its path item's, such as an upload host. Absent when neither declares any. */
  servers?: Array<InputServer>
  /** Ways to authenticate, from the operation or else the document. Any one entry is enough. `[]` means no auth. */
  auth?: Array<AuthRequirement>
}

/**
 * Operation served over HTTP. `method` and `path` are guaranteed.
 *
 * @example
 * ```ts
 * const operation: HttpOperationNode = {
 *   kind: 'Operation',
 *   operationId: 'listPets',
 *   protocol: 'http',
 *   method: 'GET',
 *   path: '/pets',
 *   tags: [],
 *   parameters: [],
 *   responses: [],
 * }
 * ```
 */
export type HttpOperationNode = OperationNodeBase & {
  /** Transport the operation belongs to. */
  protocol?: 'http'
  /** HTTP method like `'GET'`. */
  method: HttpMethod
  /** Path string, for example `/pets/{petId}`, with `{param}` notation preserved. */
  path: string
}

/** Operation for a non-HTTP transport. HTTP-only fields are forbidden. */
export type GenericOperationNode = OperationNodeBase & { protocol?: never; method?: never; path?: never }

/**
 * AST node representing one API operation.
 *
 * Discriminated on `protocol`: an {@link HttpOperationNode} (`protocol: 'http'`) guarantees
 * `method` and `path`, while a {@link GenericOperationNode} omits them. Narrow with
 * `ast.http.isOperation(node)` or `node.protocol === 'http'` before reading `method`/`path`.
 */
export type OperationNode = HttpOperationNode | GenericOperationNode

/** The operations a plugin keeps, as one node. A template with `kind: 'Operations'` gets it once, after every operation. */
export type OperationsNode = BaseNode & { kind: 'Operations'; operations: Array<OperationNode> }

/** Where a parameter is sent. `querystring` carries the whole query string as one value, serialized per `contentType`. */
export type ParameterLocation = 'path' | 'query' | 'header' | 'cookie' | 'querystring'

/** Parameter serialization style, controlling how a parameter value is rendered into the request. */
export type ParameterStyle = 'matrix' | 'label' | 'form' | 'simple' | 'spaceDelimited' | 'pipeDelimited' | 'deepObject' | 'cookie'

/**
 * AST node representing one operation parameter.
 *
 * @example
 * ```ts
 * const param: ParameterNode = {
 *   kind: 'Parameter',
 *   name: 'petId',
 *   in: 'path',
 *   schema: createSchema({ type: 'string' }),
 *   required: true,
 * }
 * ```
 */
export type ParameterNode = BaseNode & {
  kind: 'Parameter'
  /** Parameter name. */
  name: string
  /** Parameter location (`path`, `query`, `header`, `cookie`, or `querystring`). */
  in: ParameterLocation
  /** Parameter schema. */
  schema: SchemaNode
  /** Whether the parameter is required. */
  required: boolean
  /**
   * Serialization style. Absent when the source omits it, leaving consumers to apply the
   * per-location default.
   */
  style?: ParameterStyle
  /**
   * Whether array and object values expand into separate values. Absent when the source omits it,
   * leaving consumers to apply the default for the style.
   */
  explode?: boolean
  /**
   * Whether reserved characters (RFC 3986 `:/?#[]@!$&'()*+,;=`) are sent as-is instead of
   * percent-encoded. Absent when the source omits it.
   */
  allowReserved?: boolean
  /**
   * Media type of a parameter described with `content` instead of `schema`, for example
   * `application/json` when the value is sent as a JSON-encoded string. Absent for `schema` parameters.
   */
  contentType?: string
  /**
   * Serialization settings per property of a `content` parameter, from the `encoding` of its media type. An OpenAPI 3.2
   * `querystring` parameter sent as `application/x-www-form-urlencoded` uses it to set `style` and `explode` per field.
   */
  encoding?: Record<string, EncodingNode>
  examples?: Array<ExampleNode>
  deprecated?: boolean
  allowEmptyValue?: boolean
  /** Vendor extensions (`x-*` keys) from the source parameter, copied as-is. */
  extensions?: Record<string, unknown>
}

/**
 * AST node representing one named object property.
 *
 * @example
 * ```ts
 * const property: PropertyNode = {
 *   kind: 'Property',
 *   name: 'id',
 *   schema: createSchema({ type: 'integer' }),
 *   required: true,
 * }
 * ```
 */
export type PropertyNode = BaseNode & {
  kind: 'Property'
  /** Property key. */
  name: string
  /** Property schema. */
  schema: SchemaNode
  /** Whether the property is required. */
  required: boolean
}

/**
 * AST node representing an operation request body.
 *
 * Body schemas live exclusively inside the `content` array (one entry per content type),
 * mirroring {@link ResponseNode}.
 *
 * @example
 * ```ts
 * const requestBody: RequestBodyNode = {
 *   kind: 'RequestBody',
 *   required: true,
 *   content: [{ kind: 'Content', contentType: 'application/json', schema: createSchema({ type: 'string' }) }],
 * }
 * ```
 */
export type RequestBodyNode = BaseNode & {
  kind: 'RequestBody'
  /** Request body description carried over from the spec. */
  description?: string
  /**
   * Whether the request body is required (`requestBody.required: true` in the spec).
   * When `false` or absent, the generated `data` parameter should be optional.
   */
  required?: boolean
  /**
   * Content type entries for this request body.
   *
   * When the adapter `contentType` option is set, this array contains exactly one entry for
   * that content type. Otherwise it contains one entry per content type declared in the spec,
   * so plugins can generate code for every variant (for example, separate hooks for
   * `application/json` and `multipart/form-data`).
   */
  content?: Array<ContentNode>
  /** Vendor extensions (`x-*` keys) from the source request body, copied as-is. */
  extensions?: Record<string, unknown>
}

export type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/**
 * Response status code literal used by operations.
 *
 * Includes three-digit HTTP status code strings, ranges such as `"2xx"`, and `"default"` for catch-all responses.
 *
 * @example
 * ```ts
 * const status: StatusCode = '200'
 * const fallback: StatusCode = 'default'
 * ```
 */
export type StatusCode = `${1 | 2 | 3 | 4 | 5}${Digit}${Digit}` | `${1 | 2 | 3 | 4 | 5}xx` | 'default'

/**
 * AST node representing one operation response variant.
 *
 * Mirrors {@link OperationNode.requestBody}: the response body schemas live exclusively inside
 * the `content` array (one entry per content type), so the same schema is never duplicated at the
 * node root and inside `content`.
 *
 * @example
 * ```ts
 * const response: ResponseNode = {
 *   kind: 'Response',
 *   statusCode: '200',
 *   content: [{ kind: 'Content', contentType: 'application/json', schema: createSchema({ type: 'string' }) }],
 * }
 * ```
 */
export type ResponseNode = BaseNode & {
  /** Node kind. */
  kind: 'Response'
  /** HTTP status code or `'default'` for a fallback response. */
  statusCode: StatusCode
  summary?: string
  /** Optional response description. */
  description?: string
  /**
   * All available content type entries for this response.
   *
   * For a response that declares content, the array holds exactly one entry for the adapter
   * `contentType` option when it is set. Otherwise it holds one entry per content type declared in
   * the spec, so that plugins can generate a union of response types (e.g. `application/json` and
   * `application/xml`). A body-less response always keeps a single entry whose `contentType` is `''`
   * and whose `schema` is the empty/`void` placeholder, even when the option is set.
   *
   * @example
   * ```ts
   * // spec response declares both application/json and application/xml
   * response.content[0].contentType // 'application/json'
   * response.content[1].contentType // 'application/xml'
   * ```
   */
  content?: Array<ContentNode>
  /** Response headers, as `in: 'header'` parameters. `Content-Type` is left out. */
  headers?: Array<ParameterNode>
  links?: Record<string, ResponseLink>
  /** Vendor extensions (`x-*` keys) from the source response, copied as-is. */
  extensions?: Record<string, unknown>
}

/** A link to another operation. `parameters` and `requestBody` hold runtime expressions such as `$response.body#/id`. */
export type ResponseLink = {
  operationId?: string
  operationRef?: string
  parameters?: Record<string, unknown>
  requestBody?: unknown
  description?: string
  server?: InputServer
}

/** How one body property is serialized, from the `encoding` entry of its media type. */
export type EncodingNode = {
  /** Content type of the part, for example `'application/json'` for a multipart property. */
  contentType?: string
  /** Serialization style of the property. */
  style?: ParameterStyle
  /** Whether array and object values expand into separate values. */
  explode?: boolean
  /** Whether reserved characters are sent as-is instead of percent-encoded. */
  allowReserved?: boolean
  encoding?: Record<string, EncodingNode>
  prefixEncoding?: Array<EncodingNode>
  itemEncoding?: EncodingNode
}

export type ExampleNode = { name?: string; summary?: string; description?: string; value?: unknown; serializedValue?: string }

/**
 * AST node representing one content-type entry of a request body or response.
 *
 * There is one entry per content type declared in the spec (e.g. `application/json`,
 * `multipart/form-data`), and each entry holds its own body schema.
 *
 * @example
 * ```ts
 * const content: ContentNode = {
 *   kind: 'Content',
 *   contentType: 'application/json',
 *   schema: createSchema({ type: 'string' }),
 * }
 * ```
 */
export type ContentNode = BaseNode & {
  /** Node kind. */
  kind: 'Content'
  /** The content type for this entry (e.g. `'application/json'`), or `''` for a response without a body. */
  contentType: string
  /** Body schema for this content type. For a stream it is the same node as `stream.schema`. */
  schema?: SchemaNode
  /** Set when the content is a stream of items (an event stream, JSON Lines, a channel of messages) instead of one body. */
  stream?: {
    /** Schema of one item, such as one event of `text/event-stream` or one line of JSON Lines. */
    schema?: SchemaNode
    /**
     * What `schema` describes for an event stream.
     * - `'event'` the parsed event with its `event`, `data`, `id` and `retry` fields
     * - `'data'` only the `data` payload, which the client wraps in its own event type
     */
    shape?: 'event' | 'data'
  }
  /**
   * Property keys to exclude from the generated type via `Omit<Type, Keys>`.
   * Set when a referenced schema has `readOnly`/`writeOnly` fields that should be omitted.
   */
  keysToOmit?: Array<string> | null
  /** Serialization settings per body property that sets at least one field in the spec's `encoding`. */
  encoding?: Record<string, EncodingNode>
  examples?: Array<ExampleNode>
  /** Serialization of the first parts by position, for a body sent as an array of parts such as `multipart/mixed`. */
  prefixEncoding?: Array<EncodingNode>
  /** Serialization of every part after `prefixEncoding`, for a body sent as an array of parts such as `multipart/mixed`. */
  itemEncoding?: EncodingNode
  /** Vendor extensions (`x-*` keys) from the source media type, copied as-is. */
  extensions?: Record<string, unknown>
}

/** Subset of {@link SchemaType} covering the primitives plus `object`, `array`, and `date`; `schemaTypes` documents each. */
export type PrimitiveSchemaType =
  | 'string'
  | 'number'
  | 'integer'
  | 'bigint'
  | 'boolean'
  | 'null'
  | 'any'
  | 'unknown'
  | 'void'
  | 'never'
  | 'object'
  | 'array'
  | 'date'

/** Scalar schema types without extra object/array/ref structure or constraints. `blob` stays for compatibility, but a blob node is a `BlobSchemaNode`. */
export type ScalarSchemaType = 'boolean' | 'null' | 'any' | 'unknown' | 'void' | 'never' | 'blob' | 'ipv4' | 'ipv6'

/** Fields shared by all schema nodes. */
export type SchemaNodeBase = BaseNode & {
  /** Node kind. */
  kind: 'Schema'
  /**
   * Schema name for named definitions (for example, `"Pet"`).
   * Inline schemas omit this field.
   * `null` means Kubb has processed this and determined there is no applicable name.
   * `undefined` means the name has not been set yet.
   */
  name?: string | null
  /** Short schema title. */
  title?: string
  /** Schema description text. */
  description?: string
  /** Whether `null` is allowed. */
  nullable?: boolean
  /** Whether the field is optional. */
  optional?: boolean
  /** Both optional and nullable (`optional` + `nullable`). */
  nullish?: boolean
  /** Whether the schema is deprecated. */
  deprecated?: boolean
  /** Whether the schema is read-only. */
  readOnly?: boolean
  /** Whether the schema is write-only. */
  writeOnly?: boolean
  /** Default value. */
  default?: unknown
  /** Example values from an `examples` array. */
  examples?: Array<unknown>
  /**
   * Base primitive type.
   * For example, this is `'string'` for a `uuid` schema.
   */
  primitive?: PrimitiveSchemaType
  /** Schema `format` value. */
  format?: string
  externalDocs?: ExternalDocs
  /** Vendor extensions (`x-*` keys) from the source schema, copied as-is. */
  extensions?: Record<string, unknown>
  /**
   * `if`/`then`/`else`, `dependentRequired` and `dependentSchemas`. A required `unknown` property in `if` means "key is present".
   * Visitors do not walk it.
   */
  conditionals?: Array<{ if: SchemaNode; then?: SchemaNode; else?: SchemaNode }>
}

/**
 * Object schema with ordered properties.
 *
 * @example
 * ```ts
 * const objectSchema: ObjectSchemaNode = {
 *   kind: 'Schema',
 *   type: 'object',
 *   properties: [],
 * }
 * ```
 */
export type ObjectSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'object'
  /** Primitive type, always `'object'` for object schemas. */
  primitive: 'object'
  /** Ordered object properties. */
  properties: Array<PropertyNode>
  /**
   * Additional object properties behavior:
   * - `true`: allow any value
   * - `false`: reject unknown properties
   * - `SchemaNode`: allow values that match that schema
   * - `undefined`: no additional properties constraint (open object)
   */
  additionalProperties?: SchemaNode | boolean
  /** Pattern-based property schemas. */
  patternProperties?: Record<string, SchemaNode>
  /**
   * Schema that each property name must match.
   *
   * @example
   * ```ts
   * const objectSchema: ObjectSchemaNode = {
   *   kind: 'Schema',
   *   type: 'object',
   *   primitive: 'object',
   *   properties: [],
   *   propertyNames: { kind: 'Schema', type: 'string', primitive: 'string', pattern: '^[a-z]+$' },
   * }
   * ```
   */
  propertyNames?: SchemaNode
  /** Minimum number of properties allowed. */
  min?: number
  /** Maximum number of properties allowed. */
  max?: number
  /** @deprecated Use `min`. Removed in Kubb v6. */
  minProperties?: number
  /** @deprecated Use `max`. Removed in Kubb v6. */
  maxProperties?: number
}

/**
 * Array-like schema (`array` or `tuple`).
 *
 * @example
 * ```ts
 * const arraySchema: ArraySchemaNode = {
 *   kind: 'Schema',
 *   type: 'array',
 *   items: [],
 * }
 * ```
 */
export type ArraySchemaNode = SchemaNodeBase & {
  /** Schema type discriminator (`array` or `tuple`). */
  type: 'array' | 'tuple'
  /** Item schemas. */
  items?: Array<SchemaNode>
  /** Tuple rest-item schema for elements beyond positional `items`. */
  rest?: SchemaNode
  /** Minimum item count (or tuple length). */
  min?: number
  /** Maximum item count (or tuple length). */
  max?: number
  /** Whether all items must be unique. */
  unique?: boolean
  /** At least `min` (default 1) and at most `max` items match `schema`. Visitors do not walk `schema`. */
  contains?: { schema: SchemaNode; min?: number; max?: number }
}

/** Shared shape for union and intersection schemas. */
export type CompositeSchemaNodeBase = SchemaNodeBase & {
  /** Member schemas. */
  members?: Array<SchemaNode>
}

/**
 * Union schema, often from `oneOf` or `anyOf`.
 *
 * @example
 * ```ts
 * const unionSchema: UnionSchemaNode = {
 *   kind: 'Schema',
 *   type: 'union',
 *   members: [],
 * }
 * ```
 */
export type UnionSchemaNode = CompositeSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'union'
  /** Discriminator property name for a polymorphic union. */
  discriminatorPropertyName?: string
  /**
   * How many union members must be valid.
   * - `'one'`: exactly one member, from `oneOf`
   * - `'any'`: any number of members, from `anyOf`
   */
  strategy?: 'one' | 'any'
}

/**
 * Intersection schema, often from `allOf`.
 *
 * @example
 * ```ts
 * const intersectionSchema: IntersectionSchemaNode = {
 *   kind: 'Schema',
 *   type: 'intersection',
 *   members: [],
 * }
 * ```
 */
export type IntersectionSchemaNode = CompositeSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'intersection'
}

/** Negation from `not`: the value must not match its single member. Printers that cannot express it return `null`. */
export type NotSchemaNode = CompositeSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'not'
}

/** One named enum item. */
export type EnumValueNode = {
  /** Enum item name. */
  name: string
  /** Enum item value. */
  value: string | number | boolean
  /** Primitive type of the enum value. */
  primitive: 'string' | 'number' | 'boolean'
  /**
   * Label for the enum item, taken from the `x-enumDescriptions` or
   * `x-enum-descriptions` vendor extension. A printer can render it as
   * a comment on the matching enum member.
   */
  description?: string
}

/**
 * Enum schema node.
 *
 * @example
 * ```ts
 * const enumSchema: EnumSchemaNode = {
 *   kind: 'Schema',
 *   type: 'enum',
 *   enumValues: ['a', 'b'],
 * }
 * ```
 */
export type EnumSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'enum'
  /** Enum values in simple form. */
  enumValues?: Array<string | number | boolean | null>
  /**
   * Enum values in named form.
   * If present, this is used instead of `enumValues`.
   */
  namedEnumValues?: Array<EnumValueNode>
  /** The referenced enum these values narrow, such as `PetType` for a discriminant `'cat'`. Not walked, so it adds no import. */
  memberOf?: RefSchemaNode
}

/**
 * Reference schema that points to another schema definition.
 *
 * @example
 * ```ts
 * const refSchema: RefSchemaNode = {
 *   kind: 'Schema',
 *   type: 'ref',
 *   ref: '#/components/schemas/Pet',
 * }
 * ```
 */
export type RefSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'ref'
  /**
   * Referenced schema name.
   * `null` means Kubb has processed this and determined there is no applicable name.
   */
  name?: string | null
  /**
   * Original `$ref` path, for example, `#/components/schemas/Order`.
   * Used to resolve names later.
   */
  ref?: string
  /**
   * Emitted name of the referenced schema when it differs from the pointer's last segment,
   * for example after a collision rename (`Order` becomes `OrderSchema`) or a macro rename.
   * Resolve display and import names through `ast.ref.getName`, which prefers this field and
   * falls back to the pointer segment, then `name`.
   */
  targetName?: string
  /** Pattern copied from a sibling `pattern` field. */
  pattern?: string
  /**
   * The fully-parsed schema this ref resolves to, so its structure (`primitive`, `properties`)
   * can be read without following the reference. Populated during parsing when the
   * definition resolves, `null` when it can't or the ref is circular, and `undefined` when
   * resolution has not been attempted.
   */
  schema?: SchemaNode | null
}

/**
 * Datetime schema.
 *
 * @example
 * ```ts
 * const datetimeSchema: DatetimeSchemaNode = { kind: 'Schema', type: 'datetime' }
 * ```
 */
export type DatetimeSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'datetime'
  /** Whether the datetime includes a timezone offset (`dateType: 'stringOffset'`). */
  offset?: boolean
  /** Whether the datetime is local (no timezone, `dateType: 'stringLocal'`). */
  local?: boolean
}

/** Shared base for `date` and `time` schemas. */
export type TemporalSchemaNodeBase = SchemaNodeBase & {
  /** Output representation in generated code. */
  representation: 'date' | 'string'
}

/**
 * Date schema node.
 *
 * @example
 * ```ts
 * const dateSchema: DateSchemaNode = { kind: 'Schema', type: 'date', representation: 'string' }
 * ```
 */
export type DateSchemaNode = TemporalSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'date'
}

/**
 * Time schema node.
 *
 * @example
 * ```ts
 * const timeSchema: TimeSchemaNode = { kind: 'Schema', type: 'time', representation: 'string' }
 * ```
 */
export type TimeSchemaNode = TemporalSchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'time'
}

/** The value a string encodes, such as a JSON document or `base64` bytes. Visitors do not walk `schema`. */
export type StringContent = { mediaType?: string; encoding?: string; schema?: SchemaNode }

/**
 * String schema node.
 *
 * @example
 * ```ts
 * const stringSchema: StringSchemaNode = { kind: 'Schema', type: 'string' }
 * ```
 */
export type StringSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'string'
  /** Minimum string length. */
  min?: number
  /** Maximum string length. */
  max?: number
  /** Regex pattern. */
  pattern?: string
  /** The value the string encodes, such as a JSON document or `base64` bytes. Visitors do not walk `schema`. */
  content?: StringContent
}

/**
 * Numeric schema (`number`, `integer`, or `bigint`).
 *
 * @example
 * ```ts
 * const numberSchema: NumberSchemaNode = { kind: 'Schema', type: 'number' }
 * ```
 */
export type NumberSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'number' | 'integer' | 'bigint'
  /** Minimum value. */
  min?: number
  /** Maximum value. */
  max?: number
  /** Bounds the value may not equal: it must be greater than `min` and less than `max`. */
  exclusive?: { min?: number; max?: number }
  /** @deprecated Use `exclusive.min`. Removed in Kubb v6. */
  exclusiveMinimum?: number
  /** @deprecated Use `exclusive.max`. Removed in Kubb v6. */
  exclusiveMaximum?: number
  /** The value must be a multiple of this number. */
  multipleOf?: number
}

/**
 * Scalar schema with no extra constraints.
 *
 * @example
 * ```ts
 * const anySchema: ScalarSchemaNode = { kind: 'Schema', type: 'any' }
 * ```
 */
export type ScalarSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'boolean' | 'null' | 'any' | 'unknown' | 'void' | 'never' | 'ipv4' | 'ipv6'
}

/** Binary data schema node, such as a `format: binary` string. */
export type BlobSchemaNode = SchemaNodeBase & {
  type: 'blob'
  /** The media type and encoding of the bytes, from `contentMediaType` and `contentEncoding`. */
  content?: StringContent
}

/**
 * URL schema node.
 * Can include a path template for template literal types.
 *
 * @example
 * ```ts
 * const urlSchema: UrlSchemaNode = { kind: 'Schema', type: 'url', path: '/pets/{petId}' }
 * ```
 */
export type UrlSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'url'
  /** Path template, for example, `'/pets/{petId}'`. */
  path?: string
  /** Minimum string length. */
  min?: number
  /** Maximum string length. */
  max?: number
}

/**
 * Format-string schema for string-based formats that support length constraints.
 *
 * @example
 * ```ts
 * const uuidSchema: FormatStringSchemaNode = { kind: 'Schema', type: 'uuid', min: 36, max: 36 }
 * ```
 */
export type FormatStringSchemaNode = SchemaNodeBase & {
  /** Schema type discriminator. */
  type: 'uuid' | 'email'
  /** Minimum string length. */
  min?: number
  /** Maximum string length. */
  max?: number
}

/** Union of all schema node types. */
export type SchemaNode =
  | ObjectSchemaNode
  | ArraySchemaNode
  | UnionSchemaNode
  | IntersectionSchemaNode
  | NotSchemaNode
  | EnumSchemaNode
  | RefSchemaNode
  | DatetimeSchemaNode
  | DateSchemaNode
  | TimeSchemaNode
  | StringSchemaNode
  | NumberSchemaNode
  | UrlSchemaNode
  | FormatStringSchemaNode
  | ScalarSchemaNode
  | BlobSchemaNode

/** JSDoc documentation metadata attached to code declarations. */
export type JSDocNode = {
  /**
   * JSDoc comment lines. `undefined` entries are filtered out during rendering.
   *
   * @example
   * ```ts
   * ['@description A pet resource', '@deprecated']
   * ```
   */
  comments?: Array<string | undefined>
}

/**
 * AST node representing a TypeScript `const` declaration.
 *
 * Mirrors the props of the `Const` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createConst({ name: 'pet', export: true, asConst: true })
 * // export const pet = ... as const
 * ```
 */
export type ConstNode = BaseNode & {
  kind: 'Const'
  /** Name of the constant declaration. */
  name: string
  /** Whether the declaration should be exported. */
  export?: boolean | null
  /**
   * Explicit type annotation.
   *
   * @example Type reference
   * `'Pet'`
   */
  type?: string | null
  /** JSDoc documentation metadata. */
  JSDoc?: JSDocNode | null
  /** Whether to append `as const` to the declaration. */
  asConst?: boolean | null
  /**
   * Child nodes representing the value of the constant (children of the `Const` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode>
}

/**
 * AST node representing a TypeScript `type` alias declaration.
 *
 * Mirrors the props of the `Type` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createType({ name: 'Pet', export: true })
 * // export type Pet = ...
 * ```
 */
export type TypeNode = BaseNode & {
  kind: 'Type'
  /** Name of the type alias. */
  name: string
  /** Whether the declaration should be exported. */
  export?: boolean | null
  /**
   * How the declaration is written.
   * - `'type'` declares `type Name = …`
   * - `'interface'` declares `interface Name { … }`, so the body must be an object type
   *
   * @default 'type'
   */
  syntax?: 'type' | 'interface' | null
  /** JSDoc documentation metadata. */
  JSDoc?: JSDocNode | null
  /**
   * Child nodes representing the type body (children of the `Type` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode>
}

/** Fields shared by function and arrow function declarations. */
export type FunctionNodeBase = BaseNode & {
  /** Name of the function. */
  name: string
  /** Whether the function is a default export. */
  default?: boolean | null
  /**
   * Function parameter list as a pre-rendered string, written verbatim between the parentheses.
   *
   * @example
   * `'id: string, config: Config = {}'`
   */
  params?: string | null
  /** Whether the function should be exported. */
  export?: boolean | null
  /** Whether the function is async. When `true`, the return type is wrapped in `Promise<>`. */
  async?: boolean | null
  /**
   * TypeScript generic type parameters.
   *
   * @example Constrained generics
   * `['T', 'U extends string']`
   */
  generics?: string | Array<string> | null
  /**
   * Return type annotation.
   *
   * @example Type reference
   * `'Pet'`
   */
  returnType?: string | null
  /** JSDoc documentation metadata. */
  JSDoc?: JSDocNode | null
  /**
   * Child nodes representing the function body (children of the `Function` component).
   * Each entry is a {@link CodeNode}. Use {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode>
}

/**
 * AST node representing a TypeScript `function` declaration.
 *
 * Mirrors the props of the `Function` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createFunction({ name: 'getPet', export: true, async: true, returnType: 'Pet' })
 * // export async function getPet(): Promise<Pet> { ... }
 * ```
 */
export type FunctionNode = FunctionNodeBase & { kind: 'Function' }

/**
 * AST node representing a TypeScript arrow function (`const name = () => { ... }`).
 *
 * Mirrors the props of the `Function.Arrow` component from `@kubb/renderer-jsx`.
 * The `children` prop of the component is represented as `nodes`.
 *
 * @example
 * ```ts
 * createArrowFunction({ name: 'getPet', export: true, singleLine: true })
 * // export const getPet = () => ...
 * ```
 */
export type ArrowFunctionNode = FunctionNodeBase & {
  kind: 'ArrowFunction'
  /** Render the arrow function body as a single-line expression. */
  singleLine?: boolean | null
}

/**
 * AST node representing a raw text/string fragment in the source output.
 *
 * Used instead of bare `string` values so that all entries in `nodes` arrays
 * are typed `CodeNode` objects rather than a mixed `CodeNode | string` union.
 *
 * @example
 * ```ts
 * createText('return fetch(id)')
 * // { kind: 'Text', value: 'return fetch(id)' }
 * ```
 */
export type TextNode = BaseNode & {
  kind: 'Text'
  /** The raw string content. */
  value: string
}

/**
 * AST node representing a blank line in the source output.
 *
 * Corresponds to `<br/>` in JSX components. `printNodes` turns a `Break` between two
 * statements into one blank line. Consecutive breaks, and breaks at the start or end of
 * the list, are folded away, so a `Break` never produces more than one blank line.
 *
 * @example
 * ```ts
 * createBreak()
 * // { kind: 'Break' }
 * ```
 */
export type BreakNode = BaseNode & { kind: 'Break' }

/**
 * AST node representing a raw JSX fragment in the source output.
 *
 * Mirrors the `Jsx` component from `@kubb/renderer-jsx`. Embeds raw JSX/TSX markup
 * (including fragments `<>…</>`) directly in generated code.
 *
 * @example
 * ```ts
 * createJsx('<>\n  <a href={href}>Open</a>\n</>')
 * // { kind: 'Jsx', value: '<>\n  <a href={href}>Open</a>\n</>' }
 * ```
 */
export type JsxNode = BaseNode & {
  kind: 'Jsx'
  /** The raw JSX string content. */
  value: string
}

/**
 * Union of all code-generation AST nodes.
 *
 * These nodes mirror the JSX components from `@kubb/renderer-jsx` and are used as
 * structured children in {@link SourceNode.nodes}.
 */
export type CodeNode = ConstNode | TypeNode | FunctionNode | ArrowFunctionNode | TextNode | BreakNode | JsxNode

/** Supported file extensions. */
export type Extname = '.ts' | '.js' | '.tsx' | '.json' | `.${string}`

export type ImportName = string | Array<string | { propertyName: string; name?: string }>

/** Whether a declaration exists only at compile time (`'type'`) or also at runtime (`'value'`). */
export type Space = 'type' | 'value'

/** One name an import or export brings across, as in the ECMAScript `ImportEntry` record. */
export type ModuleName = {
  /** Name in the other module: `'default'` for its default export, `'*'` for the whole module. */
  name: string
  /** Local name for an import, or the exported name for an export. */
  alias?: string | null
  /**
   * Type or value.
   * @default 'value'
   */
  space?: Space | null
}

/**
 * Represents a language-agnostic import/dependency declaration.
 *
 * @example Named import (TypeScript: `import { useState } from 'react'`)
 * ```ts
 * createImport({ names: [{ name: 'useState' }], path: 'react' })
 * ```
 *
 * @example Default import (TypeScript: `import React from 'react'`)
 * ```ts
 * createImport({ names: [{ name: 'default', alias: 'React' }], path: 'react' })
 * ```
 *
 * @example Type-only import (TypeScript: `import type { FC } from 'react'`)
 * ```ts
 * createImport({ names: [{ name: 'FC', space: 'type' }], path: 'react' })
 * ```
 *
 * @example Namespace import (TypeScript: `import * as React from 'react'`)
 * ```ts
 * createImport({ names: [{ name: '*', alias: 'React' }], path: 'react' })
 * ```
 */
export type ImportNode = BaseNode & {
  kind: 'Import'
  /** The names the import brings in. `ast.file.getNames` also reads the deprecated fields. */
  names?: Array<ModuleName> | null
  /**
   * Import name(s) to be used.
   *
   * @deprecated Use `names`. Removed in Kubb v6.
   */
  name: ImportName
  /**
   * Path for the import.
   *
   * @example
   * `'@kubb/core'`
   */
  path: string
  /**
   * Add a type-only import prefix.
   *
   * @deprecated Set `space: 'type'` on each name. Removed in Kubb v6.
   */
  isTypeOnly?: boolean | null
  /**
   * Import the entire module as a namespace.
   *
   * @deprecated Use `{ name: '*', alias }` in `names`. Removed in Kubb v6.
   */
  isNameSpace?: boolean | null
  /** When set, the import path is resolved relative to this root. */
  root?: string | null
}

/**
 * Represents a language-agnostic export/public API declaration.
 *
 * @example Named export (TypeScript: `export { Pets } from './Pets'`)
 * ```ts
 * createExport({ names: [{ name: 'Pets' }], path: './Pets' })
 * ```
 *
 * @example Type-only export (TypeScript: `export type { Pet } from './Pet'`)
 * ```ts
 * createExport({ names: [{ name: 'Pet', space: 'type' }], path: './Pet' })
 * ```
 *
 * @example Wildcard export (TypeScript: `export * from './utils'`)
 * ```ts
 * createExport({ names: [{ name: '*' }], path: './utils' })
 * ```
 *
 * @example Namespace alias (TypeScript: `export * as utils from './utils'`)
 * ```ts
 * createExport({ names: [{ name: '*', alias: 'utils' }], path: './utils' })
 * ```
 */
export type ExportNode = BaseNode & {
  kind: 'Export'
  /** The names the export passes on. `ast.file.getNames` also reads the deprecated fields. */
  names?: Array<ModuleName> | null
  /**
   * Export name(s) to be used. When omitted, generates a wildcard export.
   *
   * @deprecated Use `names`. Removed in Kubb v6.
   */
  name?: string | Array<string> | null
  /**
   * Path for the export.
   *
   * @example
   * `'@kubb/core'`
   */
  path: string
  /**
   * Add a type-only export prefix.
   *
   * @deprecated Set `space: 'type'` on each name. Removed in Kubb v6.
   */
  isTypeOnly?: boolean | null
  /**
   * Export as an aliased namespace.
   *
   * @deprecated Use `{ name: '*', alias }` in `names`. Removed in Kubb v6.
   */
  asAlias?: boolean | null
}

/**
 * Represents a fragment of source code within a file.
 *
 * @example Named exportable source
 * ```ts
 * createSource({ name: 'Pet', nodes: [createText('export type Pet = { id: number }')], export: true })
 * ```
 *
 * @example Inline unnamed code block
 * ```ts
 * createSource({ nodes: [createText('const x = 1')] })
 * ```
 */
export type SourceNode = BaseNode & {
  kind: 'Source'
  /** Optional name identifying this source (used for deduplication and barrel generation). */
  name?: string | null
  /** Type or value. When unset, a source whose first node is a `Type` is a type. */
  space?: Space | null
  /**
   * Mark this source as a type-only export.
   *
   * @deprecated Use `space: 'type'`. Removed in Kubb v6.
   */
  isTypeOnly?: boolean | null
  /** Mark this source as an exported declaration, which barrels list. The source text carries its own `export` keyword. */
  export?: boolean | null
  /** Mark this exported source as the module's default export. Barrels skip it, since they can't re-export it by name. */
  default?: boolean | null
  /** @deprecated Use `export`. Removed in Kubb v6. */
  isExportable?: boolean | null
  /** @deprecated Use `export`. Removed in Kubb v6. */
  isIndexable?: boolean | null
  /**
   * Marks the source as a definition that importing files absorb instead of import. `expression` is
   * the declaration's right-hand side, such as `{ body: Pet }`.
   *
   * @deprecated Set `inline` on the file. Removed in Kubb v6.
   */
  inline?: { expression: string } | null
  /**
   * Child nodes that make up this source fragment, in DOM order.
   * Use a {@link TextNode} for raw string content.
   */
  nodes?: Array<CodeNode>
}

/**
 * Represents a fully resolved file in the AST.
 *
 * Created via `createFile()`, which computes the `id`, `name`, and `extname` from the input
 * and deduplicates `imports`, `exports`, and `sources`.
 *
 * @example
 * ```ts
 * const file = createFile({
 *   baseName: 'petStore.ts',
 *   path: 'src/models/petStore.ts',
 *   sources: [createSource({ name: 'Pet', nodes: [createText('export type Pet = { id: number }')], export: true })],
 *   imports: [createImport({ names: [{ name: 'z' }], path: 'zod' })],
 *   exports: [createExport({ names: [{ name: 'Pet' }], path: './petStore' })],
 * })
 * // file.id   = SHA256 hash of the path
 * // file.name = 'petStore'
 * // file.extname = '.ts'
 * ```
 */
export type FileNode<TMeta extends object = object> = BaseNode & {
  kind: 'File'
  /**
   * Unique identifier derived from a SHA256 hash of the file path. `createFile`
   * computes it, so callers do not need to provide it.
   */
  id: string
  /**
   * File name without extension, derived from `baseName`.
   *
   * @see https://nodejs.org/api/path.html#pathformatpathobject
   */
  name: string
  /**
   * File base name, including extension, shaped like `${name}${extname}`.
   *
   * @see https://nodejs.org/api/path.html#pathbasenamepath-suffix
   */
  baseName: `${string}.${string}`
  /** Full qualified path to the file. */
  path: string
  /** File extension extracted from `baseName`. */
  extname: Extname
  /** Deduplicated list of source code fragments. */
  sources: Array<SourceNode>
  /** Deduplicated list of import declarations. */
  imports: Array<ImportNode>
  /** Deduplicated list of export declarations. */
  exports: Array<ExportNode>
  /** Optional metadata attached to this file, read by plugins during barrel generation. */
  meta?: TMeta
  /**
   * Optional banner prepended to the generated file content.
   * Accepts `null` so `resolver.default.banner()` results can be passed directly.
   */
  banner?: string | null
  /**
   * Optional footer appended to the generated file content.
   * Accepts `null` so `resolver.default.footer()` results can be passed directly.
   */
  footer?: string | null
  /**
   * Absolute on-disk path to copy into the output, through the parser's `copy` hook when it has one.
   *
   * Use to emit a real source file shipped inside a package (a template) into the generated
   * folder. When set, `copy` provides the file content and any `sources` nodes are ignored for
   * output; `sources` may still carry `name`/`export` so barrel generation
   * treats the file the same as a rendered one.
   */
  copy?: string | null
  /** Marks a file that is never written. Each file that imports from it gets the body of each imported declaration, such as `{ body: Pet }`, in place of its name. */
  inline?: boolean | null
}
