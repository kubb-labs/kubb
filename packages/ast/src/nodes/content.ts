import { nodeKinds } from '../constants.ts'
import { nodeFactory } from './base.ts'
import type { ContentNode } from './generated.ts'

export type { ContentNode, EncodingNode, ExampleNode } from './generated.ts'

/**
 * Creates a `ContentNode` for a single request-body or response content type.
 */
export const createContent = nodeFactory<ContentNode>(nodeKinds.content)
