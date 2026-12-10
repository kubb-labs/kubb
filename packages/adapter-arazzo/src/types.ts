import type { AdapterOasOptions, AdapterOasResolvedOptions, ParserOptions } from '@kubb/adapter-oas'
import type { AdapterFactoryOptions, ast } from '@kubb/kit'

export type ArazzoSourceDescription = {
  name: string
  url: string
  type: 'openapi' | 'arazzo' | (string & {})
}

export type ArazzoParameter = {
  name: string
  in?: 'path' | 'query' | 'header' | 'cookie' | 'querystring'
  value?: unknown
  reference?: string
}

export type ArazzoCriterion = {
  condition: string
  context?: string
  type?: 'simple' | 'regex' | 'jsonpath' | Record<string, unknown>
}

export type ArazzoFailureAction = {
  name: string
  type: 'end' | 'retry' | 'goto'
  stepId?: string
  workflowId?: string
  retryAfter?: number
  retryLimit?: number
  criteria?: Array<ArazzoCriterion>
}

export type ArazzoSuccessAction = {
  name: string
  type: 'end' | 'goto'
  stepId?: string
  workflowId?: string
  criteria?: Array<ArazzoCriterion>
}

export type ArazzoRequestBody = {
  contentType?: string
  payload?: unknown
  replacements?: Array<{ target: string; value: unknown }>
}

export type ArazzoStep = {
  stepId: string
  description?: string
  operationId?: string
  operationPath?: string
  workflowId?: string
  parameters?: Array<ArazzoParameter>
  requestBody?: ArazzoRequestBody
  successCriteria?: Array<ArazzoCriterion>
  onSuccess?: Array<ArazzoSuccessAction>
  onFailure?: Array<ArazzoFailureAction>
  outputs?: Record<string, string>
}

export type ArazzoWorkflow = {
  workflowId: string
  summary?: string
  description?: string
  inputs?: Record<string, unknown>
  dependsOn?: Array<string>
  steps: Array<ArazzoStep>
  successActions?: Array<ArazzoSuccessAction>
  failureActions?: Array<ArazzoFailureAction>
  outputs?: Record<string, string>
  parameters?: Array<ArazzoParameter>
}

export type ArazzoInfo = {
  title: string
  summary?: string
  description?: string
  version: string
}

export type ArazzoComponents = {
  inputs?: Record<string, Record<string, unknown>>
  parameters?: Record<string, ArazzoParameter>
  successActions?: Record<string, ArazzoSuccessAction>
  failureActions?: Record<string, ArazzoFailureAction>
}

/** Parsed Arazzo 1.0 or 1.1 workflow specification document. */
export type ArazzoDocument = {
  arazzo: string
  $self?: string
  info: ArazzoInfo
  sourceDescriptions: Array<ArazzoSourceDescription>
  workflows: Array<ArazzoWorkflow>
  components?: ArazzoComponents
  [key: string]: unknown
}

/** Resolved HTTP operation or sub-workflow call target for an Arazzo step. */
export type ResolvedWorkflowStepTarget =
  | {
      kind: 'http'
      sourceName: string
      oasSpecSlug: string
      operationId: string
      fnName: string
      method: string
      path: string
    }
  | {
      kind: 'workflow'
      sourceName: string
      arazzoSpecSlug: string
      workflowId: string
      fnName: string
    }

/** Resolved workflow step metadata attached to {@link ResolvedWorkflowExtension}. */
export type ResolvedWorkflowStep = {
  stepId: string
  description?: string
  target: ResolvedWorkflowStepTarget
  parameters: Array<ArazzoParameter>
  payload?: unknown
  contentType?: string
  replacements?: Array<{ target: string; value: unknown }>
  successCriteria: Array<ArazzoCriterion>
  onFailure: Array<ArazzoFailureAction>
  onSuccess?: Array<ArazzoSuccessAction>
  outputs: Record<string, string>
}

/** Resolved workflow metadata attached under `x-kubb-arazzo` on each workflow `OperationNode`. */
export type ResolvedWorkflowExtension = {
  workflowId: string
  arazzoSpecSlug: string
  summary?: string
  description?: string
  dependsOn?: Array<string>
  parameters?: Array<ArazzoParameter>
  successActions?: Array<ArazzoSuccessAction>
  failureActions?: Array<ArazzoFailureAction>
  steps: Array<ResolvedWorkflowStep>
  outputs: Record<string, string>
}

/**
 * Configuration for `@kubb/adapter-arazzo`. Shares schema and validation conventions with `adapterOas`.
 */
export type AdapterArazzoOptions = Pick<AdapterOasOptions, 'validate' | 'discriminator' | 'enums'> & Partial<ParserOptions>

/**
 * Adapter options after defaults have been applied.
 */
export type AdapterArazzoResolvedOptions = Pick<
  AdapterOasResolvedOptions,
  'validate' | 'discriminator' | 'enums' | 'dateType' | 'integerType' | 'unknownType' | 'emptySchemaType' | 'enumSuffix'
>

export type AdapterArazzo = AdapterFactoryOptions<'arazzo', AdapterArazzoOptions, AdapterArazzoResolvedOptions, ArazzoDocument>

export type ParsedArazzoBundle = {
  doc: ArazzoDocument
  inputNode: ast.InputNode
  workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
}
