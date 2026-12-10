import { camelCase, escapePointerToken, pascalCase } from '@internals/utils'
import { ast, Diagnostics } from '@kubb/kit'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import { inferExprSchema } from './infer.ts'
import { claimUniqueName, parseWorkflowInputs } from './inputs.ts'
import { pickExtensions } from './load.ts'
import type { AdapterArazzoResolvedOptions, ArazzoDocument, ArazzoWorkflow, ResolvedArazzoStep, ResolvedWorkflowExtension } from './types.ts'
import { collectSpecIssues, parseOperationRef, resolveOasStepTarget, type OasSourceEntry, type SpecIssue, type SubArazzoSourceEntry } from './validate.ts'

export type WorkflowResolutionContext = {
  doc: ArazzoDocument
  arazzoSpecSlug: string
  options: AdapterArazzoResolvedOptions
  oasSources: Map<string, OasSourceEntry>
  subArazzoSources: Map<string, SubArazzoSourceEntry>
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
  operationNode: ast.OperationNode
}

type ResolverState = WorkflowResolutionContext & {
  knownOasNames: Set<string>
  knownSubArazzoNames: Set<string>
  defaultOasSourceName: string
  defaultArazzoSourceName: string
  workflowBaseNames: ReadonlyArray<string>
  takenSchemaNames: Set<string>
  inputSchemas: Map<number, ast.SchemaNode>
  workflowIndexById: Map<string, number>
  workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  resolvedResults: Map<number, ResolvedWorkflowEntry>
  resolving: Set<string>
}

function buildResolvedStep(step: NonNullable<ArazzoWorkflow['steps']>[number], target: ResolvedArazzoStep['target']): ResolvedArazzoStep {
  return {
    stepId: step.stepId,
    description: step.description,
    target,
    parameters: step.parameters ?? [],
    payload: step.requestBody?.payload,
    ...(step.requestBody?.contentType && { contentType: step.requestBody.contentType }),
    ...(step.requestBody?.replacements && { replacements: step.requestBody.replacements }),
    successCriteria: step.successCriteria ?? [],
    onFailure: step.onFailure ?? [],
    ...(step.onSuccess && { onSuccess: step.onSuccess }),
    outputs: step.outputs ?? {},
  }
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
  const subRef = step.workflowId!
  const { sourceName, targetId } = parseOperationRef(subRef, '', state.knownSubArazzoNames)
  const explicitSubSource = sourceName ? state.subArazzoSources.get(sourceName) : undefined
  let resolvedSourceName = sourceName
  let subSlug = state.arazzoSpecSlug
  let subOutputs: Map<string, ast.SchemaNode> | undefined

  if (sourceName) {
    if (explicitSubSource) {
      subSlug = explicitSubSource.slug
      subOutputs = explicitSubSource.bundle.workflowOutputSchemas.get(targetId)
    }
  } else if (state.workflowIndexById.has(targetId)) {
    resolvedSourceName = state.arazzoSpecSlug
    resolveWorkflowAt(state.workflowIndexById.get(targetId)!, state)
    subOutputs = state.workflowOutputSchemas.get(targetId)
  } else if (state.defaultArazzoSourceName) {
    const fallbackSource = state.subArazzoSources.get(state.defaultArazzoSourceName)
    if (fallbackSource) {
      resolvedSourceName = state.defaultArazzoSourceName
      subSlug = fallbackSource.slug
      subOutputs = fallbackSource.bundle.workflowOutputSchemas.get(targetId)
    }
  }

  if (!subOutputs) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Workflow '${wf.workflowId}' step '${step.stepId}' references unknown sub-workflow '${subRef}'.`,
      help: 'Check that the `workflowId` exists in this document or in a referenced `arazzo` entry under `sourceDescriptions`.',
      location: { kind: 'operation', pointer: stepPointer },
    })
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
    workflowId: targetId,
    fnName: camelCase(targetId),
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
  const extension: ResolvedWorkflowExtension = {
    workflowId: wf.workflowId,
    arazzoSpecSlug,
    ...(wf.summary !== undefined && { summary: wf.summary }),
    ...(wf.description !== undefined && { description: wf.description }),
    ...(wf.dependsOn && { dependsOn: wf.dependsOn }),
    ...(wf.parameters && { parameters: wf.parameters }),
    ...(wf.successActions && { successActions: wf.successActions }),
    ...(wf.failureActions && { failureActions: wf.failureActions }),
    steps: resolvedSteps,
    outputs: wf.outputs ?? {},
  }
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
      content: [
        ast.factory.createContent({
          contentType: 'application/json',
          schema: ast.factory.createSchema({
            type: 'ref',
            name: inputRefName,
            ref: `#/components/schemas/${escapePointerToken(inputRefName)}`,
            ...(inputSchema.name && inputSchema.name !== inputRefName ? { targetName: inputSchema.name } : {}),
            schema: inputSchema,
          }),
        }),
      ],
    },
    responses: [
      ast.factory.createResponse({
        statusCode: '200',
        pointer: `#/workflows/${wfIndex}/outputs`,
        description: wf.summary ?? `${wf.workflowId} workflow output`,
        content: [
          ast.factory.createContent({
            contentType: 'application/json',
            schema: ast.factory.createSchema({
              type: 'ref',
              name: outputSchemaName,
              ref: `#/components/schemas/${escapePointerToken(outputSchemaName)}`,
              schema: outputSchema,
            }),
          }),
        ],
      }),
    ],
    extensions: { ...pickExtensions(wf), [ARAZZO_EXTENSION_KEY]: extension },
  })
}

function resolveWorkflowAt(wfIndex: number, state: ResolverState): ResolvedWorkflowEntry {
  const existing = state.resolvedResults.get(wfIndex)
  if (existing) return existing

  const wf = state.doc.workflows[wfIndex]!
  if (state.resolving.has(wf.workflowId)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidSpec,
      severity: 'error',
      message: `Circular sub-workflow reference involving "${wf.workflowId}".`,
      help: 'Break the recursive `workflowId` loop between workflows.',
      location: { kind: 'operation', pointer: `#/workflows/${wfIndex}` },
    })
  }

  state.resolving.add(wf.workflowId)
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
    state.workflowOutputSchemas.set(wf.workflowId, wfOutputsMap)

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
    state.resolving.delete(wf.workflowId)
  }
}

/**
 * Resolves every workflow in an Arazzo document into typed schemas, `GenericOperationNode`s,
 * workflow output maps (for parent Arazzo workflows), and validation issues.
 */
export async function resolveBundleWorkflows(context: WorkflowResolutionContext): Promise<BundleResolutionResult> {
  const { doc, options, oasSources, subArazzoSources, signal } = context
  const issues = collectSpecIssues(doc, subArazzoSources)
  const takenBases = new Set<string>()
  const workflowBaseNames = doc.workflows.map((wf) => claimUniqueName(pascalCase(wf.workflowId || 'workflow'), takenBases))
  const { inputSchemas, extraSchemas, takenNames } = await parseWorkflowInputs({ doc, workflowBaseNames, options, signal })

  const workflowIndexById = new Map<string, number>()
  doc.workflows.forEach((wf, index) => {
    if (wf.workflowId && !workflowIndexById.has(wf.workflowId)) {
      workflowIndexById.set(wf.workflowId, index)
    }
  })

  const state: ResolverState = {
    ...context,
    knownOasNames: new Set(oasSources.keys()),
    knownSubArazzoNames: new Set(subArazzoSources.keys()),
    defaultOasSourceName: doc.sourceDescriptions?.find((src) => src.type === 'openapi')?.name ?? '',
    defaultArazzoSourceName: doc.sourceDescriptions?.find((src) => src.type === 'arazzo')?.name ?? '',
    workflowBaseNames,
    takenSchemaNames: takenNames,
    inputSchemas,
    workflowIndexById,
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
