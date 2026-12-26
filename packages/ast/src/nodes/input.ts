import { nodeKinds } from '../constants.ts'
import type { BaseNode } from './base.ts'
import type { OperationNode, ReceivedOperationNode } from './operation.ts'
import type { SchemaNode } from './schema.ts'

/**
 * A variable declared by a server URL template.
 */
export type InputServerVariable = {
  default?: string
  enum?: Array<string>
  description?: string
}

/**
 * A server from the source document, with `{variable}` placeholders filled from their defaults.
 */
export type InputServer = {
  url: string
  name?: string
  description?: string
  /**
   * The transport the server speaks, such as `'https'`, `'kafka'`, or `'mqtt'`, when the source names one.
   * An OpenAPI server has none, since its `url` carries the scheme.
   */
  protocol?: string
  /**
   * Variables of the source URL template, with `default` and `enum` values as strings. `url` already
   * has their defaults filled in, so this tells a templated server apart from a literal one.
   * Absent when the server declares none.
   */
  variables?: Record<string, InputServerVariable>
}

export type ExternalDocs = { url: string; description?: string }

export type InputTag = {
  name: string
  summary?: string
  description?: string
  /**
   * Name of the tag this tag nests under. `group: { type: 'tag' }` places its files in the parent's folder.
   */
  parent?: string
  kind?: string
  externalDocs?: ExternalDocs
}

export type OAuthFlow = {
  authorizationUrl?: string
  deviceAuthorizationUrl?: string
  tokenUrl?: string
  refreshUrl?: string
  scopes?: Record<string, string>
}

/**
 * How a client sends a credential, in the same shape as the `Auth` object the generated clients pass to `auth`.
 */
export type AuthCredential =
  | { type: 'http'; scheme: 'bearer' | 'basic' | (string & {}); bearerFormat?: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string }
  | { type: 'oauth2'; flows: Record<string, OAuthFlow>; metadataUrl?: string }
  | { type: 'openIdConnect'; url?: string }
  | { type: 'mutualTLS' }

/**
 * One way to authenticate, keyed by `name`, which operations refer to in `auth`.
 */
export type AuthScheme = {
  name: string
  description?: string
  deprecated?: boolean
  credential: AuthCredential
}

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
  /**
   * API title from `info.title` in the source document.
   */
  title?: string
  /**
   * API description from `info.description` in the source document.
   */
  description?: string
  /**
   * API version string from `info.version` in the source document.
   */
  version?: string
  summary?: string
  termsOfService?: string
  contact?: { name?: string; url?: string; email?: string }
  license?: { name: string; identifier?: string; url?: string }
  externalDocs?: ExternalDocs
  /**
   * Resolved base URL from the first matching server entry in the source document.
   */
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
  /**
   * Vendor extensions (`x-*` keys) from the document root, copied as-is. Absent when the root has none.
   */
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
  /**
   * Node kind.
   */
  kind: 'Input'
  /**
   * All schema nodes in the document.
   */
  schemas: Array<SchemaNode>
  /**
   * All operation nodes in the document.
   */
  operations: Array<OperationNode>
  /**
   * Received operations, those with `direction: 'receive'`: every webhook, then every operation's callbacks.
   * Kept apart from `operations` so a plugin generates for them only when it asks to. Absent when the document has none.
   */
  webhooks?: Array<ReceivedOperationNode>
  /**
   * Document metadata populated by the adapter.
   */
  meta: InputMeta
}

/**
 * Creates an `InputNode`, defaulting `schemas`/`operations` to empty arrays and `meta` to an empty
 * object. Every call allocates fresh defaults so no two inputs share them.
 *
 * @example
 * ```ts
 * const input = createInput()
 * // { kind: 'Input', schemas: [], operations: [] }
 * ```
 */
export function createInput(overrides: Partial<Omit<InputNode, 'kind'>> = {}): InputNode {
  return { schemas: [], operations: [], meta: {}, ...overrides, kind: nodeKinds.input }
}
