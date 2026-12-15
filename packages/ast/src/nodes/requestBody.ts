import { nodeKinds } from '../constants.ts'
import { nodeFactory } from './base.ts'
import type { RequestBodyNode } from './generated.ts'

export type { RequestBodyNode } from './generated.ts'

/**
 * Creates a `RequestBodyNode`.
 */
export const createRequestBody = nodeFactory<RequestBodyNode>(nodeKinds.requestBody)
