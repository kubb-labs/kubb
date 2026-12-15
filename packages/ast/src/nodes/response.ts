import { nodeKinds } from '../constants.ts'
import { createContent } from '../generated/factories.ts'
import type { ContentNode, ResponseNode, SchemaNode } from '../generated/nodes.ts'

export type { Digit, ResponseLink, ResponseNode, StatusCode } from '../generated/nodes.ts'

export type ResponseInput = Pick<ResponseNode, 'statusCode'> &
  Partial<Omit<ResponseNode, 'kind' | 'statusCode' | 'content'>> & {
    content?: Array<ContentNode>
    schema?: SchemaNode
    mediaType?: string | null
    keysToOmit?: Array<string> | null
  }

/**
 * Creates a `ResponseNode`. A single legacy `schema` (with optional `mediaType`/`keysToOmit`)
 * is normalized into one `content` entry.
 *
 * @example
 * ```ts
 * const response = createResponse({
 *   statusCode: '200',
 *   content: [createContent({ contentType: 'application/json', schema: createSchema({ type: 'object', properties: [] }) })],
 * })
 * ```
 */
export function createResponse(props: ResponseInput): ResponseNode {
  const { schema, mediaType, keysToOmit, content, ...rest } = props
  const entries = content ?? (schema ? [createContent({ contentType: mediaType ?? 'application/json', schema, keysToOmit: keysToOmit ?? null })] : undefined)

  return { ...rest, content: entries, kind: nodeKinds.response }
}
