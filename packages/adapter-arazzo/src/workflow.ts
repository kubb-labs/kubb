import type { adapterOas } from '@kubb/adapter-oas'
import { camelCase, escapePointerToken, pascalCase } from '@internals/utils'
import { ast } from '@kubb/kit'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import { inferExprSchema } from './infer.ts'
import { claimUniqueName, parseWorkflowInputs } from './inputs.ts'
import { pickExtensions } from './load.ts'
import type { AdapterArazzoResolvedOptions, ArazzoDocument, ArazzoWorkflow, ResolvedWorkflowExtension, ResolvedWorkflowStep } from './types.ts'
import {
  assertNotCyclicWorkflow,
  collectSpecIssues,
  createBundleLookup,
  resolveOasStepTarget,
  resolveSubWorkflowTarget,
  type ArazzoSourceEntry,
  type BundleLookup,
  type OasSourceEntry,
  type SpecIssue,
} from './validate.ts'

export type WorkflowResolutionContext = {
  doc: ArazzoDocument
  arazzoSpecSlug: string
  options: AdapterArazzoResolvedOptions
  oasSources: Map<string, OasSourceEntry>
  arazzoSources: Map<string, ArazzoSourceEntry>
  schemaAdapter?: ReturnType<typeof adapterOas>
  signal?: AbortSignal
}

export type BundleResolutionResult = {
  schemas: Array<ast.SchemaNode>
  operations: Array<ast.OperationNode>
  workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  issues: Array<SpecIssue>
}

type ResolvedWorkflowEntry = {
  inputSchema: ast.SchemaNode
  outputSchema: ast.SchemaNode
  outputsMap: Map<string, ast.SchemaNode>
  operationNode: ast.OperationNode
}

type ResolverState = WorkflowResolutionContext &
  BundleLookup & {
    workflowBaseNames: ReadonlyArray<string>
    takenSchemaNames: Set<string>
    inputSchemas: Map<number, ast.SchemaNode>
    workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
    resolvedResults: Map<number, ResolvedWorkflowEntry>
    resolving: Set<string>
  }

function toResolvedStep(step: NonNullable<ArazzoWorkflow['steps']>[number], target: ResolvedWorkflowStep['target']): ResolvedWorkflowStep {
  const { contentType, replacements, payload } = step.requestBody ?? {}
  const resolved: ResolvedWorkflowStep = {
    stepId: step.stepId,
    description: step.description,
    target,
    parameters: step.parameters ?? [],
    payload,
    successCriteria: step.successCriteria ?? [],
    onFailure: step.onFailure ?? [],
    outputs: step.outputs ?? {},
  }
  if (contentType) resolved.contentType = contentType
  if (replacements) resolved.replacements = replacements
  if (step.onSuccess) resolved.onSuccess = step.onSuccess
  return resolved
}

function inferOutputsRecord(
  outputs: Record<string, string> | undefined,
  inferContext: Omit<Parameters<typeof inferExprSchema>[0], 'expr'>,
): Map<string, ast.SchemaNode> {
  const result = new Map<string, ast.SchemaNode>()
  for (const [key, expr] of Object.entries(outputs ?? {})) {
    result.set(key, inferExprSchema({ expr, ...inferContext }))
  }
  return result
}

function resolveSubWorkflowStep({
  workflow,
  step,
  stepPointer,
  inputSchema,
  stepOutputSchemas,
  state,
}: {
  workflow: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  inputSchema: ast.SchemaNode
  stepOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  state: ResolverState
}): ResolvedWorkflowStep {
  const target = resolveSubWorkflowTarget({ workflow, step, stepPointer, lookup: state, arazzoSources: state.arazzoSources })
  let resolvedSourceName: string
  let subWorkflowSlug: string
  let subWorkflowOutputs: Map<string, ast.SchemaNode>

  if (target.kind === 'local') {
    resolvedSourceName = state.arazzoSpecSlug
    subWorkflowSlug = state.arazzoSpecSlug
    subWorkflowOutputs = resolveWorkflowAt(target.workflowIndex, state).outputsMap
  } else {
    resolvedSourceName = target.sourceName
    subWorkflowSlug = target.entry.slug
    subWorkflowOutputs = target.outputs
  }

  stepOutputSchemas.set(
    step.stepId,
    inferOutputsRecord(step.outputs, {
      stepOutputMap: stepOutputSchemas,
      subWorkflowOutputs,
      inputSchema,
      unknownType: state.options.unknownType,
    }),
  )

  return toResolvedStep(step, {
    kind: 'workflow',
    sourceName: resolvedSourceName,
    arazzoSpecSlug: subWorkflowSlug,
    workflowId: target.targetId,
    fnName: camelCase(target.targetId),
  })
}

function resolveHttpStep({
  workflow,
  step,
  stepPointer,
  inputSchema,
  stepOutputSchemas,
  state,
}: {
  workflow: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  inputSchema: ast.SchemaNode
  stepOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  state: ResolverState
}): ResolvedWorkflowStep {
  const { targetSourceName, oasSource, targetOperation } = resolveOasStepTarget({
    workflow,
    step,
    stepPointer,
    doc: state.doc,
    defaultOasSourceName: state.defaultOasSourceName,
    knownOasNames: state.knownOasNames,
    oasSources: state.oasSources,
  })
  stepOutputSchemas.set(
    step.stepId,
    inferOutputsRecord(step.outputs, {
      stepOutputMap: stepOutputSchemas,
      operation: targetOperation,
      inputSchema,
      unknownType: state.options.unknownType,
    }),
  )

  return toResolvedStep(step, {
    kind: 'http',
    sourceName: targetSourceName,
    oasSpecSlug: oasSource.slug,
    operationId: targetOperation.operationId,
    fnName: camelCase(targetOperation.operationId),
    method: targetOperation.method,
    path: targetOperation.path,
  })
}

const WORKFLOW_EXT_OPTIONAL_KEYS = ['summary', 'description', 'dependsOn', 'parameters', 'successActions', 'failureActions'] as const

function toWorkflowExtension({
  workflow,
  arazzoSpecSlug,
  resolvedSteps,
}: {
  workflow: ArazzoWorkflow
  arazzoSpecSlug: string
  resolvedSteps: Array<ResolvedWorkflowStep>
}): ResolvedWorkflowExtension {
  const extension: ResolvedWorkflowExtension = {
    workflowId: workflow.workflowId,
    arazzoSpecSlug,
    steps: resolvedSteps,
    outputs: workflow.outputs ?? {},
  }
  for (const key of WORKFLOW_EXT_OPTIONAL_KEYS) {
    if (workflow[key] !== undefined) {
      ;(extension as Record<string, unknown>)[key] = workflow[key]
    }
  }
  return extension
}

function createSchemaRefContent(name: string, schema: ast.SchemaNode): Array<ast.ContentNode> {
  return [
    ast.factory.createContent({
      contentType: 'application/json',
      schema: ast.factory.createSchema({
        type: 'ref',
        name,
        ref: `#/components/schemas/${escapePointerToken(name)}`,
        schema,
      }),
    }),
  ]
}

function toWorkflowOperation({
  workflow,
  workflowIndex,
  baseName,
  arazzoSpecSlug,
  inputSchema,
  outputSchema,
  resolvedSteps,
}: {
  workflow: ArazzoWorkflow
  workflowIndex: number
  baseName: string
  arazzoSpecSlug: string
  inputSchema: ast.SchemaNode
  outputSchema: ast.SchemaNode
  resolvedSteps: Array<ResolvedWorkflowStep>
}): ast.OperationNode {
  const inputRefName = inputSchema.name ?? `${baseName}Input`
  const outputSchemaName = outputSchema.name ?? `${baseName}Output`

  return ast.factory.createOperation({
    operationId: workflow.workflowId,
    pointer: `#/workflows/${workflowIndex}`,
    summary: workflow.summary,
    description: workflow.description,
    requestBody: {
      required: true,
      pointer: `#/workflows/${workflowIndex}/inputs`,
      content: createSchemaRefContent(inputRefName, inputSchema),
    },
    responses: [
      ast.factory.createResponse({
        statusCode: '200',
        pointer: `#/workflows/${workflowIndex}/outputs`,
        description: workflow.summary ?? `${workflow.workflowId} workflow output`,
        content: createSchemaRefContent(outputSchemaName, outputSchema),
      }),
    ],
    extensions: { ...pickExtensions(workflow), [ARAZZO_EXTENSION_KEY]: toWorkflowExtension({ workflow, arazzoSpecSlug, resolvedSteps }) },
  })
}

function resolveWorkflowAt(workflowIndex: number, state: ResolverState): ResolvedWorkflowEntry {
  const existing = state.resolvedResults.get(workflowIndex)
  if (existing) return existing

  const workflow = state.doc.workflows[workflowIndex]!
  assertNotCyclicWorkflow({ visiting: state.resolving, workflowId: workflow.workflowId, workflowIndex })

  if (workflow.workflowId) state.resolving.add(workflow.workflowId)
  try {
    const baseName = state.workflowBaseNames[workflowIndex]!
    const inputSchema =
      state.inputSchemas.get(workflowIndex) ??
      ast.factory.createSchema({
        type: 'object',
        primitive: 'object',
        name: `${baseName}Input`,
        pointer: `#/workflows/${workflowIndex}/inputs`,
        properties: [],
      })

    const stepOutputSchemas = new Map<string, Map<string, ast.SchemaNode>>()
    const resolvedSteps = (workflow.steps ?? []).map((step, stepIndex) => {
      const stepPointer = `#/workflows/${workflowIndex}/steps/${stepIndex}`
      return step.workflowId
        ? resolveSubWorkflowStep({ workflow, step, stepPointer, inputSchema, stepOutputSchemas, state })
        : resolveHttpStep({ workflow, step, stepPointer, inputSchema, stepOutputSchemas, state })
    })

    const workflowOutputsMap = inferOutputsRecord(workflow.outputs, {
      stepOutputMap: stepOutputSchemas,
      inputSchema,
      unknownType: state.options.unknownType,
    })
    if (workflow.workflowId) {
      state.workflowOutputSchemas.set(workflow.workflowId, workflowOutputsMap)
    }

    const outputSchemaName = claimUniqueName(`${baseName}Output`, state.takenSchemaNames)
    const outputSchema = ast.factory.createSchema({
      type: 'object',
      primitive: 'object',
      name: outputSchemaName,
      pointer: `#/workflows/${workflowIndex}/outputs`,
      properties: [...workflowOutputsMap.entries()].map(([name, schema]) => ast.factory.createProperty({ name, required: true, schema })),
    })

    const entry = {
      inputSchema,
      outputSchema,
      outputsMap: workflowOutputsMap,
      operationNode: toWorkflowOperation({
        workflow,
        workflowIndex,
        baseName,
        arazzoSpecSlug: state.arazzoSpecSlug,
        inputSchema,
        outputSchema,
        resolvedSteps,
      }),
    }
    state.resolvedResults.set(workflowIndex, entry)
    return entry
  } finally {
    if (workflow.workflowId) state.resolving.delete(workflow.workflowId)
  }
}

/**
 * Resolves every workflow in an Arazzo document into typed schemas, `GenericOperationNode`s,
 * workflow output maps (for parent Arazzo workflows), and validation issues.
 */
export async function resolveBundleWorkflows(context: WorkflowResolutionContext): Promise<BundleResolutionResult> {
  const { doc, options, oasSources, arazzoSources, schemaAdapter, signal } = context
  const issues = collectSpecIssues({ doc, arazzoSources })
  const takenBases = new Set<string>()
  const workflowBaseNames = doc.workflows.map((workflow) => claimUniqueName(pascalCase(workflow.workflowId || 'workflow'), takenBases))
  const { inputSchemas, extraSchemas, takenNames } = await parseWorkflowInputs({
    doc,
    workflowBaseNames,
    options,
    schemaAdapter,
    signal,
  })

  const state: ResolverState = {
    ...context,
    ...createBundleLookup({ doc, oasSources, arazzoSources }),
    workflowBaseNames,
    takenSchemaNames: takenNames,
    inputSchemas,
    workflowOutputSchemas: new Map(),
    resolvedResults: new Map(),
    resolving: new Set(),
  }

  const schemas: Array<ast.SchemaNode> = [...extraSchemas]
  const operations: Array<ast.OperationNode> = []

  for (let i = 0; i < doc.workflows.length; i += 1) {
    const resolved = resolveWorkflowAt(i, state)
    schemas.push(resolved.inputSchema, resolved.outputSchema)
    operations.push(resolved.operationNode)
  }

  return { schemas, operations, workflowOutputSchemas: state.workflowOutputSchemas, issues }
}
