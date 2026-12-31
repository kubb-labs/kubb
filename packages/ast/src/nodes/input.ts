import { nodeKinds } from './node-kinds.ts'
import type { BaseNode, Loose } from './base.ts'
import type { OperationNode } from './operation.ts'
import type { SchemaNode } from './schema.ts'

/**
 * A variable declared by a server URL template.
 */
export type InputServerVariable = {
  default?: string | undefined
  enum?: Array<string> | undefined
  description?: string | undefined
}

/**
 * A server from the source document, with `{variable}` placeholders filled from their defaults.
 */
export type InputServer = {
  url: string
  name?: string | undefined
  description?: string | undefined
  /**
   * Variables of the source URL template, with `default` and `enum` values as strings. `url` already
   * has their defaults filled in, so this tells a templated server apart from a literal one.
   * Absent when the server declares none.
   */
  variables?: Record<string, InputServerVariable> | undefined
}

export type ExternalDocs = { url: string; description?: string | undefined }

export type InputTag = {
  name: string
  summary?: string | undefined
  description?: string | undefined
  /**
   * Name of the tag this tag nests under. `group: { type: 'tag' }` places its files in the parent's folder.
   */
  parent?: string | undefined
  kind?: string | undefined
  externalDocs?: ExternalDocs | undefined
}

export type OAuthFlow = {
  authorizationUrl?: string | undefined
  deviceAuthorizationUrl?: string | undefined
  tokenUrl?: string | undefined
  refreshUrl?: string | undefined
  scopes?: Record<string, string> | undefined
}

/**
 * How a client sends a credential, in the same shape as the `Auth` object the generated clients pass to `auth`.
 */
export type AuthCredential =
  | { type: 'http'; scheme: 'bearer' | 'basic' | (string & {}); bearerFormat?: string | undefined }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string }
  | { type: 'oauth2'; flows: Record<string, OAuthFlow>; metadataUrl?: string | undefined }
  | { type: 'openIdConnect'; url?: string | undefined }
  | { type: 'mutualTLS' }

/**
 * One way to authenticate, keyed by `name`, which operations refer to in `auth`.
 */
export type AuthScheme = {
  name: string
  description?: string | undefined
  deprecated?: boolean | undefined
  credential: AuthCredential
}

/**
 * One way to meet an operation's auth. Every scheme in it applies together. `scopes` are the OAuth2 or OpenID
 * Connect scopes the call needs. An empty list means the call may be sent without credentials.
 */
export type AuthRequirement = Array<{ scheme: string; scopes?: Array<string> | undefined }>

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
  title?: string | undefined
  /**
   * API description from `info.description` in the source document.
   */
  description?: string | undefined
  /**
   * API version string from `info.version` in the source document.
   */
  version?: string | undefined
  summary?: string | undefined
  termsOfService?: string | undefined
  contact?: { name?: string | undefined; url?: string | undefined; email?: string | undefined } | undefined
  license?: { name: string; identifier?: string | undefined; url?: string | undefined } | undefined
  externalDocs?: ExternalDocs | undefined
  /**
   * Resolved base URL from the first matching server entry in the source document.
   */
  baseURL?: string | undefined
  /**
   * The server index the adapter was configured with. A plugin uses it to pick the server at the same position in an
   * operation's or a path's own `servers`. It counts the source document's entries, including any without a URL.
   * Absent when the adapter was given no index.
   */
  serverIndex?: number | undefined
  servers?: Array<InputServer> | undefined
  tags?: Array<InputTag> | undefined
  auth?: Array<AuthScheme> | undefined
  /**
   * Vendor extensions (`x-*` keys) from the document root, copied as-is. Absent when the root has none.
   */
  extensions?: Record<string, unknown> | undefined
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
export function createInput(overrides: Loose<Omit<InputNode, 'kind'>> = {}): InputNode {
  return {
    ...overrides,
    schemas: overrides.schemas ?? [],
    operations: overrides.operations ?? [],
    meta: overrides.meta ?? {},
    kind: nodeKinds.input,
  }
}
