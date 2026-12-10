import type { DateTimeTypeValue, DateTypeOptions, ParserOptions } from '@kubb/adapter-oas'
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

export type ArazzoDocument = {
  arazzo: string
  $self?: string
  info: ArazzoInfo
  sourceDescriptions: Array<ArazzoSourceDescription>
  workflows: Array<ArazzoWorkflow>
  components?: ArazzoComponents
  [key: string]: unknown
}

export type ResolvedStepTarget =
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

export type ResolvedArazzoStep = {
  stepId: string
  description?: string
  target: ResolvedStepTarget
  parameters: Array<ArazzoParameter>
  payload?: unknown
  contentType?: string
  replacements?: Array<{ target: string; value: unknown }>
  successCriteria: Array<ArazzoCriterion>
  onFailure: Array<ArazzoFailureAction>
  onSuccess?: Array<ArazzoSuccessAction>
  outputs: Record<string, string>
}

export type ResolvedWorkflowExtension = {
  workflowId: string
  arazzoSpecSlug: string
  summary?: string
  description?: string
  dependsOn?: Array<string>
  parameters?: Array<ArazzoParameter>
  successActions?: Array<ArazzoSuccessAction>
  failureActions?: Array<ArazzoFailureAction>
  steps: Array<ResolvedArazzoStep>
  outputs: Record<string, string>
}

/**
 * Configuration for `@kubb/adapter-arazzo`. Shares schema and validation conventions with `adapterOas`.
 */
export type AdapterArazzoOptions = {
  /**
   * Check the Arazzo workflow document for structural issues while generating and report each as
   * `KUBB_INVALID_SPEC` without stopping the build. Run `kubb validate` to fail on spec errors.
   *
   * @default false
   */
  validate?: boolean
  /**
   * How `discriminator` fields on referenced OpenAPI `oneOf`/`anyOf` schemas are interpreted.
   *
   * @default 'preserve'
   */
  discriminator?: 'preserve' | 'propagate'
  /**
   * Where inline enums in workflow inputs live (`'inline'` on the property or `'root'` lifted).
   *
   * @default 'inline'
   */
  enums?: 'inline' | 'root'
  /**
   * How `date-time`, `date`, and `time` schemas are represented.
   *
   * @default 'string'
   */
  dateType?: DateTimeTypeValue | DateTypeOptions
  /**
   * How `int64` and `uint64` schemas map to TypeScript (`'bigint'` or `'number'`).
   *
   * @default 'bigint'
   */
  integerType?: NonNullable<ParserOptions['integerType']>
  /**
   * Fallback AST type when a schema or output expression cannot be inferred statically.
   *
   * @default 'unknown'
   */
  unknownType?: ParserOptions['unknownType']
  /**
   * AST type used for empty schemas (`{}`). Defaults to `unknownType`.
   */
  emptySchemaType?: ParserOptions['emptySchemaType']
  /**
   * Suffix appended to derived enum names.
   *
   * @default 'enum'
   */
  enumSuffix?: ParserOptions['enumSuffix']
}

export type AdapterArazzoResolvedOptions = {
  validate: boolean
  discriminator: 'preserve' | 'propagate'
  enums: 'inline' | 'root'
  enumSuffix: ParserOptions['enumSuffix']
  dateType: DateTimeTypeValue | DateTypeOptions
  integerType: NonNullable<ParserOptions['integerType']>
  unknownType: ParserOptions['unknownType']
  emptySchemaType: ParserOptions['emptySchemaType']
}

export type AdapterArazzo = AdapterFactoryOptions<'arazzo', AdapterArazzoOptions, AdapterArazzoResolvedOptions, ArazzoDocument>

export type ParsedArazzoBundle = {
  doc: ArazzoDocument
  inputNode: ast.InputNode
  workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
}
