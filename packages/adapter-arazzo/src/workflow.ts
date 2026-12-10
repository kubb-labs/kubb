import { adapterOas } from '@kubb/adapter-oas'
import { camelCase, escapePointerToken, pascalCase } from '@internals/utils'
import { ast, Diagnostics } from '@kubb/kit'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import { inferExprSchema } from './infer.ts'
import type {
  AdapterArazzoResolvedOptions,
  ArazzoDocument,
  ArazzoWorkflow,
  ParsedArazzoBundle,
  ResolvedArazzoStep,
  ResolvedWorkflowExtension,
} from './types.ts'

export type SpecIssue = {
  message: string
  help: string
  pointer: string
}

export type WorkflowResolutionContext = {
  doc: ArazzoDocument
  arazzoSpecSlug: string
  options: AdapterArazzoResolvedOptions
  oasSources: Map<string, { slug: string; url: string; input: ast.InputNode }>
  subArazzoSources: Map<string, { slug: string; bundle: ParsedArazzoBundle }>
  signal?: AbortSignal
}

export type BundleResolutionResult = {
  schemas: Array<ast.SchemaNode>
  operations: Array<ast.OperationNode>
  workflowOutputSchemas: Map<string, Map<string, ast.SchemaNode>>
  issues: Array<SpecIssue>
}

const SOURCE_DESC_PREFIX = /^\$sourceDescriptions\.([A-Za-z0-9_-]+)\.(.+)$/
const SOURCE_PATH_EXPR = /^\{\$sourceDescriptions\.([A-Za-z0-9_-]+)\.url\}(#.*)$/
const COMPONENT_INPUT_REF = /^(?:#\/components\/inputs\/|\$components\.inputs\.)(.+)$/

/**
 * Parses an operation or workflow reference such as `$sourceDescriptions.oas.getPet`,
 * `oas.getPet`, or `getPet`, preserving dots inside the target identifier.
 */
function parseOperationRef(expr: string, defaultSourceName: string, knownSources?: ReadonlySet<string>): { sourceName: string; targetId: string } {
  const clean = expr.trim()
  const fullMatch = SOURCE_DESC_PREFIX.exec(clean)
  if (fullMatch?.[1] && fullMatch[2]) {
    return { sourceName: fullMatch[1], targetId: fullMatch[2] }
  }

  const dotIdx = clean.indexOf('.')
  if (dotIdx > 0) {
    const candidateSource = clean.slice(0, dotIdx)
    const rest = clean.slice(dotIdx + 1)
    if (rest && (!knownSources || knownSources.has(candidateSource))) {
      return { sourceName: candidateSource, targetId: rest }
    }
  }

  return { sourceName: defaultSourceName, targetId: clean }
}

function safeDecodePointer(pointer: string): string {
  try {
    return decodeURIComponent(pointer)
  } catch {
    return pointer
  }
}

/**
 * Parses an Arazzo `operationPath` such as `{$sourceDescriptions.clinic.url}#/paths/~1pets/get`
 * or `#/paths/~1pets/get` into its source description name and JSON pointer.
 */
function parseOperationPathRef(expr: string, doc: ArazzoDocument, defaultSourceName: string): { sourceName: string; pointer: string } | null {
  const clean = expr.trim()
  const exprMatch = SOURCE_PATH_EXPR.exec(clean)
  if (exprMatch?.[1] && exprMatch[2]) {
    return { sourceName: exprMatch[1], pointer: exprMatch[2] }
  }

  const hashIdx = clean.indexOf('#')
  if (hashIdx === -1) return null

  const urlPart = clean.slice(0, hashIdx)
  const pointer = clean.slice(hashIdx)
  if (!urlPart) {
    return { sourceName: defaultSourceName, pointer }
  }

  const matchedSource = doc.sourceDescriptions.find((src) => src.url === urlPart)
  return matchedSource ? { sourceName: matchedSource.name, pointer } : null
}

function rewriteRefTarget(entry: string, selfSchemaName: string, componentNames: ReadonlyMap<string, string>): string {
  if (entry.startsWith('#/$defs/') || entry.startsWith('#/definitions/')) {
    return `#/components/schemas/${escapePointerToken(selfSchemaName)}${entry.slice(1)}`
  }
  const compMatch = COMPONENT_INPUT_REF.exec(entry)
  if (!compMatch?.[1]) return entry
  const [compName, ...rest] = compMatch[1].split('/')
  const mapped = compName ? (componentNames.get(compName) ?? compName) : ''
  return `#/components/schemas/${escapePointerToken(mapped)}${rest.length ? `/${rest.join('/')}` : ''}`
}

function rewriteInputRefs(value: unknown, selfSchemaName: string, componentNames: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteInputRefs(item, selfSchemaName, componentNames))
  }
  if (!value || typeof value !== 'object') {
    return value
  }

  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    out[key] =
      key === '$ref' && typeof entry === 'string'
        ? rewriteRefTarget(entry, selfSchemaName, componentNames)
        : rewriteInputRefs(entry, selfSchemaName, componentNames)
  }
  return out
}

function remapSchemaPointer(node: ast.SchemaNode, fromPrefix: string, toPrefix: string): ast.SchemaNode {
  return ast.node.transform(node, {
    schema(schemaNode) {
      if (!schemaNode.pointer?.startsWith(fromPrefix)) return undefined
      return { ...schemaNode, pointer: `${toPrefix}${schemaNode.pointer.slice(fromPrefix.length)}` }
    },
  }) as ast.SchemaNode
}

function claimUniqueName(base: string, taken: Set<string>): string {
  const baseKey = pascalCase(base)
  if (!taken.has(baseKey)) {
    taken.add(baseKey)
    return base
  }
  let count = 2
  while (taken.has(pascalCase(`${base}_${count}`))) {
    count += 1
  }
  const unique = `${base}_${count}`
  taken.add(pascalCase(unique))
  return unique
}

function buildSyntheticInputsDoc(
  doc: ArazzoDocument,
  workflowBaseNames: ReadonlyArray<string>,
): {
  inputSchemaTargets: Map<number, string>
  componentNameMap: Map<string, string>
  syntheticDoc: Record<string, unknown> | null
} {
  const componentEntries = Object.entries(doc.components?.inputs ?? {})
  const workflowsWithInputs = doc.workflows.filter((wf) => wf.inputs !== undefined).length
  if (componentEntries.length === 0 && workflowsWithInputs === 0) {
    return { inputSchemaTargets: new Map(), componentNameMap: new Map(), syntheticDoc: null }
  }

  const takenNames = new Set<string>()
  for (const base of workflowBaseNames) {
    takenNames.add(pascalCase(`${base}Output`))
  }

  const inputSchemaTargets = new Map<number, string>()
  doc.workflows.forEach((wf, index) => {
    if (wf.inputs !== undefined) {
      inputSchemaTargets.set(index, claimUniqueName(`${workflowBaseNames[index]!}Input`, takenNames))
    }
  })

  const componentNameMap = new Map<string, string>()
  for (const [name] of componentEntries) {
    componentNameMap.set(name, claimUniqueName(name, takenNames))
  }

  const syntheticSchemas: Record<string, unknown> = {}
  for (const [origName, rawSchema] of componentEntries) {
    const mappedName = componentNameMap.get(origName)!
    syntheticSchemas[mappedName] = rewriteInputRefs(rawSchema, mappedName, componentNameMap)
  }
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    syntheticSchemas[schemaName] = rewriteInputRefs(doc.workflows[index]!.inputs!, schemaName, componentNameMap)
  }

  return {
    inputSchemaTargets,
    componentNameMap,
    syntheticDoc: {
      openapi: '3.1.0',
      info: { title: doc.info.title || 'Arazzo', version: doc.info.version || '1.0.0' },
      paths: {},
      components: { schemas: syntheticSchemas },
    },
  }
}

async function parseWorkflowInputs({
  doc,
  workflowBaseNames,
  options,
  signal,
}: {
  doc: ArazzoDocument
  workflowBaseNames: ReadonlyArray<string>
  options: AdapterArazzoResolvedOptions
  signal?: AbortSignal
}): Promise<{
  inputSchemas: Map<number, ast.SchemaNode>
  extraSchemas: Array<ast.SchemaNode>
}> {
  const { inputSchemaTargets, componentNameMap, syntheticDoc } = buildSyntheticInputsDoc(doc, workflowBaseNames)
  if (!syntheticDoc) {
    return { inputSchemas: new Map(), extraSchemas: [] }
  }

  const schemaAdapter = adapterOas({
    validate: false,
    discriminator: options.discriminator,
    enums: options.enums,
    enumSuffix: options.enumSuffix,
    dateType: options.dateType,
    integerType: options.integerType,
    unknownType: options.unknownType,
    emptySchemaType: options.emptySchemaType,
  })

  const { node: parsed } = await schemaAdapter.parse({ type: 'data', data: syntheticDoc }, { signal })
  const byName = new Map(parsed.schemas.filter((s): s is ast.SchemaNode & { name: string } => Boolean(s.name)).map((s) => [s.name, s]))

  const inputSchemas = new Map<number, ast.SchemaNode>()
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    const node = byName.get(schemaName)
    if (node) {
      inputSchemas.set(index, remapSchemaPointer(node, `#/components/schemas/${escapePointerToken(schemaName)}`, `#/workflows/${index}/inputs`))
    }
  }

  const componentOriginByMapped = new Map<string, string>([...componentNameMap.entries()].map(([orig, mapped]) => [mapped, orig]))
  const claimedInputNames = new Set(inputSchemaTargets.values())
  const extraSchemas = parsed.schemas
    .filter((schema) => !schema.name || !claimedInputNames.has(schema.name))
    .map((schema) => {
      const origName = schema.name ? componentOriginByMapped.get(schema.name) : undefined
      return origName
        ? remapSchemaPointer(schema, `#/components/schemas/${escapePointerToken(schema.name!)}`, `#/components/inputs/${escapePointerToken(origName)}`)
        : schema
    })
  return { inputSchemas, extraSchemas }
}

function collectGotoIssues({
  actions,
  stepIds,
  ownerLabel,
  pointer,
  issues,
}: {
  actions: ReadonlyArray<{ name: string; type: string; stepId?: string }>
  stepIds: ReadonlySet<string>
  ownerLabel: string
  pointer: string
  issues: Array<SpecIssue>
}): void {
  for (const action of actions) {
    if (action.type === 'goto' && action.stepId && !stepIds.has(action.stepId)) {
      issues.push({
        message: `Action "${action.name}" on ${ownerLabel} targets unknown goto stepId "${action.stepId}".`,
        help: 'Point `goto.stepId` at an existing step in the same workflow.',
        pointer,
      })
    }
  }
}

function collectStepIssues(wf: ArazzoWorkflow, wfIndex: number, stepIds: ReadonlySet<string>, issues: Array<SpecIssue>): void {
  const seenSteps = new Set<string>()

  for (const [stepIndex, step] of (wf.steps ?? []).entries()) {
    const pointer = `#/workflows/${wfIndex}/steps/${stepIndex}`
    if (!step.stepId) {
      issues.push({ message: `workflows[${wfIndex}].steps[${stepIndex}] is missing a \`stepId\`.`, help: 'Set a unique `stepId` on every step.', pointer })
    } else if (seenSteps.has(step.stepId)) {
      issues.push({
        message: `Duplicate stepId "${step.stepId}" in workflow "${wf.workflowId}".`,
        help: 'Give each step inside a workflow a unique `stepId`.',
        pointer: `${pointer}/stepId`,
      })
    } else {
      seenSteps.add(step.stepId)
    }

    collectGotoIssues({
      actions: [...(step.onFailure ?? []), ...(step.onSuccess ?? [])],
      stepIds,
      ownerLabel: `step "${step.stepId}"`,
      pointer,
      issues,
    })
  }
}

function collectDependsOnIssues({
  wf,
  wfIndex,
  allWorkflowIds,
  knownSubs,
  subArazzoSources,
  issues,
}: {
  wf: ArazzoWorkflow
  wfIndex: number
  allWorkflowIds: ReadonlySet<string>
  knownSubs: ReadonlySet<string>
  subArazzoSources: ReadonlyMap<string, { slug: string; bundle: ParsedArazzoBundle }>
  issues: Array<SpecIssue>
}): void {
  for (const dep of wf.dependsOn ?? []) {
    const { sourceName, targetId } = parseOperationRef(dep, '', knownSubs)
    const exists = sourceName ? Boolean(subArazzoSources.get(sourceName)?.bundle.workflowOutputSchemas.has(targetId)) : allWorkflowIds.has(targetId)
    if (!exists) {
      issues.push({
        message: `Workflow "${wf.workflowId}" dependsOn unknown workflow "${dep}".`,
        help: 'Reference an existing local or sourceDescriptions workflowId in `dependsOn`.',
        pointer: `#/workflows/${wfIndex}/dependsOn`,
      })
    }
  }
}

function collectWorkflowIssues(
  doc: ArazzoDocument,
  subArazzoSources: ReadonlyMap<string, { slug: string; bundle: ParsedArazzoBundle }>,
  issues: Array<SpecIssue>,
): void {
  const seenWorkflows = new Set<string>()
  const allWorkflowIds = new Set(doc.workflows.map((wf) => wf.workflowId).filter(Boolean))
  const knownSubs = new Set(subArazzoSources.keys())

  for (const [wfIndex, wf] of doc.workflows.entries()) {
    if (!wf.workflowId) {
      issues.push({
        message: `workflows[${wfIndex}] is missing a \`workflowId\`.`,
        help: 'Set a unique `workflowId` on every workflow.',
        pointer: `#/workflows/${wfIndex}`,
      })
    } else if (seenWorkflows.has(wf.workflowId)) {
      issues.push({
        message: `Duplicate workflowId "${wf.workflowId}".`,
        help: 'Give each workflow in the document a unique `workflowId`.',
        pointer: `#/workflows/${wfIndex}/workflowId`,
      })
    } else {
      seenWorkflows.add(wf.workflowId)
    }

    collectDependsOnIssues({ wf, wfIndex, allWorkflowIds, knownSubs, subArazzoSources, issues })
    const stepIds = new Set((wf.steps ?? []).map((step) => step.stepId).filter(Boolean))
    collectGotoIssues({
      actions: [...(wf.successActions ?? []), ...(wf.failureActions ?? [])],
      stepIds,
      ownerLabel: `workflow "${wf.workflowId}"`,
      pointer: `#/workflows/${wfIndex}`,
      issues,
    })
    collectStepIssues(wf, wfIndex, stepIds, issues)
  }
}

function collectSourceDescriptionIssues(doc: ArazzoDocument, issues: Array<SpecIssue>): void {
  const seenNames = new Set<string>()
  for (const [index, src] of (doc.sourceDescriptions ?? []).entries()) {
    if (!src.name || !src.url) {
      issues.push({
        message: `sourceDescriptions[${index}] must declare both \`name\` and \`url\`.`,
        help: 'Add `name` and `url` to each entry in `sourceDescriptions`.',
        pointer: `#/sourceDescriptions/${index}`,
      })
      continue
    }
    if (seenNames.has(src.name)) {
      issues.push({
        message: `Duplicate sourceDescriptions name "${src.name}".`,
        help: 'Give each entry in `sourceDescriptions` a unique `name`.',
        pointer: `#/sourceDescriptions/${index}/name`,
      })
    } else {
      seenNames.add(src.name)
    }
    if (src.type !== 'openapi' && src.type !== 'arazzo') {
      issues.push({
        message: `sourceDescriptions[${index}] has unsupported type "${String(src.type)}".`,
        help: 'Set `sourceDescriptions[].type` to `"openapi"` or `"arazzo"`.',
        pointer: `#/sourceDescriptions/${index}/type`,
      })
    }
  }
}

function collectSpecIssues(doc: ArazzoDocument, subArazzoSources: ReadonlyMap<string, { slug: string; bundle: ParsedArazzoBundle }>): Array<SpecIssue> {
  const issues: Array<SpecIssue> = []
  if (typeof doc.info.title !== 'string' || doc.info.title.trim() === '') {
    issues.push({ message: 'Arazzo document `info.title` should be a non-empty string.', help: 'Set `info.title`.', pointer: '#/info/title' })
  }
  if (typeof doc.info.version !== 'string' || doc.info.version.trim() === '') {
    issues.push({ message: 'Arazzo document `info.version` should be a non-empty string.', help: 'Set `info.version`.', pointer: '#/info/version' })
  }

  collectSourceDescriptionIssues(doc, issues)
  collectWorkflowIssues(doc, subArazzoSources, issues)
  return issues
}

function findMatchingOasOperation(oasInput: ast.InputNode, targetId: string): ast.HttpOperationNode | undefined {
  const exact = oasInput.operations.find((op) => op.operationId === targetId)
  if (exact && ast.isHttpOperationNode(exact)) return exact
  const insensitive = oasInput.operations.find((op) => op.operationId.toLowerCase() === targetId.toLowerCase())
  return insensitive && ast.isHttpOperationNode(insensitive) ? insensitive : undefined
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

function resolveOasStepTarget(
  wf: ArazzoWorkflow,
  step: NonNullable<ArazzoWorkflow['steps']>[number],
  stepPointer: string,
  state: ResolverState,
): { targetSourceName: string; oasSource: { slug: string; url: string; input: ast.InputNode }; targetOp: ast.HttpOperationNode } {
  let targetSourceName = ''
  let oasSource: { slug: string; url: string; input: ast.InputNode } | undefined
  let targetOp: ast.HttpOperationNode | undefined

  if (step.operationId) {
    const { sourceName, targetId } = parseOperationRef(step.operationId, state.defaultOasSourceName, state.knownOasNames)
    targetSourceName = sourceName
    oasSource = state.oasSources.get(sourceName)
    targetOp = oasSource ? findMatchingOasOperation(oasSource.input, targetId) : undefined
  } else if (step.operationPath) {
    const parsedPath = parseOperationPathRef(step.operationPath, state.doc, state.defaultOasSourceName)
    if (parsedPath) {
      const decodedPointer = safeDecodePointer(parsedPath.pointer)
      targetSourceName = parsedPath.sourceName
      oasSource = state.oasSources.get(parsedPath.sourceName)
      const matched = oasSource?.input.operations.find((op) => op.pointer === parsedPath.pointer || op.pointer === decodedPointer)
      targetOp = matched && ast.isHttpOperationNode(matched) ? matched : undefined
    }
  } else {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidSpec,
      severity: 'error',
      message: `Step '${step.stepId}' in workflow '${wf.workflowId}' must specify operationId, operationPath, or workflowId.`,
      help: 'Set `operationId`, `operationPath`, or `workflowId` on the step.',
      location: { kind: 'operation', pointer: stepPointer },
    })
  }

  if (!oasSource || !targetOp) {
    const refLabel = step.operationId ?? step.operationPath ?? ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Step '${step.stepId}' could not resolve OpenAPI operation '${refLabel}'.`,
      help: 'Verify the `sourceDescriptions` name and target `operationId` or `operationPath`.',
      location: { kind: 'operation', pointer: stepPointer },
    })
  }

  return { targetSourceName, oasSource, targetOp }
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
  const { targetSourceName, oasSource, targetOp } = resolveOasStepTarget(wf, step, stepPointer, state)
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
    extensions: { [ARAZZO_EXTENSION_KEY]: extension },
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

    const outputSchema = ast.factory.createSchema({
      type: 'object',
      primitive: 'object',
      name: `${baseName}Output`,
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
  const { inputSchemas, extraSchemas } = await parseWorkflowInputs({ doc, workflowBaseNames, options, signal })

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
