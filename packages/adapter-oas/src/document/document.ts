import type { OpenAPIV3_1 } from 'openapi-types'
import type { ReferenceObject, SchemaObject } from '@kubb/schema-json'

/**
 * Media type used to pick a schema from an operation's request or response.
 *
 * @example
 * ```ts
 * const ct: ContentType = 'application/vnd.api+json'
 * ```
 */
export type ContentType = 'application/json' | (string & {})

/**
 * Normalized OpenAPI document after parsing.
 */
export type Document = OpenAPIV3_1.Document & Record<string, unknown>

/**
 * Single operation object (the `get`/`post`/… entry on a path item) plus any vendor extensions.
 */
export type OperationObject = OpenAPIV3_1.OperationObject & Record<string, unknown>

/**
 * Path item object holding the operations and shared parameters for a single URL path, plus the
 * OpenAPI 3.2 `additionalOperations` map for HTTP methods outside the fixed fields.
 */
export type PathItemObject = OpenAPIV3_1.PathItemObject & { additionalOperations?: Record<string, OperationObject> }

export type ResponseObject = Omit<OpenAPIV3_1.ResponseObject, 'description'> & { description?: string; summary?: string }

/**
 * How one part of a multipart body is serialized, with the OpenAPI 3.2 nested `encoding`, `prefixEncoding` and `itemEncoding`.
 */
export type EncodingObject = Omit<OpenAPIV3_1.EncodingObject, 'style'> & {
  style?: string | undefined
  encoding?: Record<string, EncodingObject> | undefined
  prefixEncoding?: Array<EncodingObject> | undefined
  itemEncoding?: EncodingObject | undefined
}

export type MediaTypeObject = Omit<OpenAPIV3_1.MediaTypeObject, 'encoding'> &
  Pick<EncodingObject, 'encoding' | 'prefixEncoding' | 'itemEncoding'> & { itemSchema?: SchemaObject | ReferenceObject }

export type ExampleObject = OpenAPIV3_1.ExampleObject & { dataValue?: unknown; serializedValue?: string }

/**
 * OpenAPI parameter object, narrowed so `in` is always one of the valid locations.
 */
export type ParameterObject = {
  in: 'cookie' | 'header' | 'path' | 'query' | 'querystring'
} & OpenAPIV3_1.ParameterObject

export type SecuritySchemeObject = {
  type?: string
  description?: string
  scheme?: string
  bearerFormat?: string
  in?: string
  name?: string
  flows?: Record<string, Record<string, unknown>>
  oauth2MetadataUrl?: string
  openIdConnectUrl?: string
  deprecated?: boolean
}

export type TagObject = OpenAPIV3_1.TagObject & { summary?: string; parent?: string; kind?: string }

/**
 * OpenAPI server object describing a base URL and its `{variable}` substitutions, with the OpenAPI 3.2 `name`.
 */
export type ServerObject = OpenAPIV3_1.ServerObject & { name?: string }

/**
 * One `{variable}` of a server URL. `default` can be a number, as in `default: 8443`.
 */
export type ServerVariableObject = OpenAPIV3_1.ServerVariableObject
