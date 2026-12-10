import type { adapterOas } from '@kubb/adapter-oas'
import { camelCase, escapePointerToken, pascalCase } from '@internals/utils'
import { ast } from '@kubb/kit'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import { inferExprSchema } from './infer.ts'
import { claimUniqueName, parseWorkflowInputs } from './inputs.ts'
import { pickExtensions } from './load.ts'
import type { AdapterArazzoResolvedOptions, ArazzoDocument, ArazzoWorkflow, ResolvedArazzoStep, ResolvedWorkflowExtension } from './types.ts'
import {
  assertNotCyclicWorkflow,
  collectSpecIssues,
  createBundleLookup,
  resolveOasStepTarget,
  resolveSubWorkflowTarget,
  type BundleLookup,
  type OasSourceEntry,
  type SpecIssue,
  type SubArazzoSourceEntry,
} from './validate.ts'

export type WorkflowResolutionContext = {
  doc: ArazzoDocument
  arazzoSpecSlug: string
  options: AdapterArazzoResolvedOptions
  oasSources: Map<string, OasSourceEntry>
  subArazzoSources: Map<string, SubArazzoSourceEntry>
  oasSchemaAdapter?: ReturnType<typeof adapterOas>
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

function buildResolvedStep(step: NonNullable<ArazzoWorkflow['steps']>[number], target: ResolvedArazzoStep['target']): ResolvedArazzoStep {
  const { contentType, replacements, payload } = step.requestBody ?? {}
  const resolved: ResolvedArazzoStep = {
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
  wf,
  step,
  stepPointer,
  inputSchema,
  stepOutputSchemas,
  state,
}: {
  wf: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  inputSchema: ast.SchemaNode
  stepOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  state: ResolverState
}): ResolvedArazzoStep {
  const target = resolveSubWorkflowTarget({ wf, step, stepPointer, lookup: state, subArazzoSources: state.subArazzoSources })
  let resolvedSourceName: string
  let subSlug: string
  let subOutputs: Map<string, ast.SchemaNode>

  if (target.kind === 'local') {
    resolvedSourceName = state.arazzoSpecSlug
    subSlug = state.arazzoSpecSlug
    subOutputs = resolveWorkflowAt(target.wfIndex, state).outputsMap
  } else {
    resolvedSourceName = target.sourceName
    subSlug = target.entry.slug
    subOutputs = target.outputs
  }

  stepOutputSchemas.set(
    step.stepId,
    inferOutputsRecord(step.outputs, {
      stepOutputMap: stepOutputSchemas,
      currentSubWfOutputs: subOutputs,
      inputSchema,
      unknownType: state.options.unknownType,
    }),
  )

  return buildResolvedStep(step, {
    kind: 'workflow',
    sourceName: resolvedSourceName,
    arazzoSpecSlug: subSlug,
    workflowId: target.targetId,
    fnName: camelCase(target.targetId),
  })
}

function resolveHttpStep({
  wf,
  step,
  stepPointer,
  inputSchema,
  stepOutputSchemas,
  state,
}: {
  wf: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  inputSchema: ast.SchemaNode
  stepOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  state: ResolverState
}): ResolvedArazzoStep {
  const { targetSourceName, oasSource, targetOp } = resolveOasStepTarget({
    wf,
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
      currentOp: targetOp,
      inputSchema,
      unknownType: state.options.unknownType,
    }),
  )

  return buildResolvedStep(step, {
    kind: 'http',
    sourceName: targetSourceName,
    oasSpecSlug: oasSource.slug,
    operationId: targetOp.operationId,
    fnName: camelCase(targetOp.operationId),
    method: targetOp.method,
    path: targetOp.path,
  })
}

const WORKFLOW_EXT_OPTIONAL_KEYS = ['summary', 'description', 'dependsOn', 'parameters', 'successActions', 'failureActions'] as const

function buildWorkflowExtension({
  wf,
  arazzoSpecSlug,
  resolvedSteps,
}: {
  wf: ArazzoWorkflow
  arazzoSpecSlug: string
  resolvedSteps: Array<ResolvedArazzoStep>
}): ResolvedWorkflowExtension {
  const extension: ResolvedWorkflowExtension = {
    workflowId: wf.workflowId,
    arazzoSpecSlug,
    steps: resolvedSteps,
    outputs: wf.outputs ?? {},
  }
  for (const key of WORKFLOW_EXT_OPTIONAL_KEYS) {
    if (wf[key] !== undefined) {
      ;(extension as Record<string, unknown>)[key] = wf[key]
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

function buildWorkflowOperation({
  wf,
  wfIndex,
  baseName,
  arazzoSpecSlug,
  inputSchema,
  outputSchema,
  resolvedSteps,
}: {
  wf: ArazzoWorkflow
  wfIndex: number
  baseName: string
  arazzoSpecSlug: string
  inputSchema: ast.SchemaNode
  outputSchema: ast.SchemaNode
  resolvedSteps: Array<ResolvedArazzoStep>
}): ast.OperationNode {
  const inputRefName = inputSchema.name ?? `${baseName}Input`
  const outputSchemaName = outputSchema.name ?? `${baseName}Output`

  return ast.factory.createOperation({
    operationId: wf.workflowId,
    pointer: `#/workflows/${wfIndex}`,
    summary: wf.summary,
    description: wf.description,
    requestBody: {
      required: true,
      pointer: `#/workflows/${wfIndex}/inputs`,
      content: createSchemaRefContent(inputRefName, inputSchema),
    },
    responses: [
      ast.factory.createResponse({
        statusCode: '200',
        pointer: `#/workflows/${wfIndex}/outputs`,
        description: wf.summary ?? `${wf.workflowId} workflow output`,
        content: createSchemaRefContent(outputSchemaName, outputSchema),
      }),
    ],
    extensions: { ...pickExtensions(wf), [ARAZZO_EXTENSION_KEY]: buildWorkflowExtension({ wf, arazzoSpecSlug, resolvedSteps }) },
  })
}

function resolveWorkflowAt(wfIndex: number, state: ResolverState): ResolvedWorkflowEntry {
  const existing = state.resolvedResults.get(wfIndex)
  if (existing) return existing

  const wf = state.doc.workflows[wfIndex]!
  assertNotCyclicWorkflow({ visiting: state.resolving, workflowId: wf.workflowId, wfIndex })

  if (wf.workflowId) state.resolving.add(wf.workflowId)
  try {
    const baseName = state.workflowBaseNames[wfIndex]!
    const inputSchema =
      state.inputSchemas.get(wfIndex) ??
      ast.factory.createSchema({
        type: 'object',
        primitive: 'object',
        name: `${baseName}Input`,
        pointer: `#/workflows/${wfIndex}/inputs`,
        properties: [],
      })

    const stepOutputSchemas = new Map<string, Map<string, ast.SchemaNode>>()
    const resolvedSteps = (wf.steps ?? []).map((step, stepIndex) => {
      const stepPointer = `#/workflows/${wfIndex}/steps/${stepIndex}`
      return step.workflowId
        ? resolveSubWorkflowStep({ wf, step, stepPointer, inputSchema, stepOutputSchemas, state })
        : resolveHttpStep({ wf, step, stepPointer, inputSchema, stepOutputSchemas, state })
    })

    const wfOutputsMap = inferOutputsRecord(wf.outputs, {
      stepOutputMap: stepOutputSchemas,
      inputSchema,
      unknownType: state.options.unknownType,
    })
    if (wf.workflowId) {
      state.workflowOutputSchemas.set(wf.workflowId, wfOutputsMap)
    }

    const outputSchemaName = claimUniqueName(`${baseName}Output`, state.takenSchemaNames)
    const outputSchema = ast.factory.createSchema({
      type: 'object',
      primitive: 'object',
      name: outputSchemaName,
      pointer: `#/workflows/${wfIndex}/outputs`,
      properties: [...wfOutputsMap.entries()].map(([name, schema]) => ast.factory.createProperty({ name, required: true, schema })),
    })

    const entry = {
      inputSchema,
      outputSchema,
      outputsMap: wfOutputsMap,
      operationNode: buildWorkflowOperation({
        wf,
        wfIndex,
        baseName,
        arazzoSpecSlug: state.arazzoSpecSlug,
        inputSchema,
        outputSchema,
        resolvedSteps,
      }),
    }
    state.resolvedResults.set(wfIndex, entry)
    return entry
  } finally {
    if (wf.workflowId) state.resolving.delete(wf.workflowId)
  }
}

/**
 * Resolves every workflow in an Arazzo document into typed schemas, `GenericOperationNode`s,
 * workflow output maps (for parent Arazzo workflows), and validation issues.
 */
export async function resolveBundleWorkflows(context: WorkflowResolutionContext): Promise<BundleResolutionResult> {
  const { doc, options, oasSources, subArazzoSources, oasSchemaAdapter, signal } = context
  const issues = collectSpecIssues({ doc, subArazzoSources })
  const takenBases = new Set<string>()
  const workflowBaseNames = doc.workflows.map((wf) => claimUniqueName(pascalCase(wf.workflowId || 'workflow'), takenBases))
  const { inputSchemas, extraSchemas, takenNames } = await parseWorkflowInputs({
    doc,
    workflowBaseNames,
    options,
    schemaAdapter: oasSchemaAdapter,
    signal,
  })

  const state: ResolverState = {
    ...context,
    ...createBundleLookup({ doc, oasSources, subArazzoSources }),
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
