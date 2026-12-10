import { ast, Diagnostics } from '@kubb/kit'
import type { ArazzoDocument, ArazzoWorkflow, ParsedArazzoBundle } from './types.ts'

export type SpecIssue = {
  message: string
  help: string
  pointer: string
}

export type OasSourceEntry = {
  slug: string
  url: string
  input: ast.InputNode
}

export type ArazzoSourceEntry = {
  slug: string
  bundle: ParsedArazzoBundle
}

const SOURCE_DESC_PREFIX = /^\$sourceDescriptions\.([A-Za-z0-9_-]+)\.(.+)$/
const SOURCE_PATH_EXPR = /^\{\$sourceDescriptions\.([A-Za-z0-9_-]+)\.url\}(#.*)$/

/**
 * Parses an operation or workflow reference such as `$sourceDescriptions.orders.GetOrder`,
 * `orders.GetOrder`, or `GetOrder`, preserving dots inside the target identifier.
 */
function parseOperationRef({ expr, defaultSourceName, knownSources }: { expr: string; defaultSourceName: string; knownSources?: ReadonlySet<string> }): {
  sourceName: string
  targetId: string
} {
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
 * Parses an Arazzo `operationPath` such as `{$sourceDescriptions.orders.url}#/paths/~1orders/get`
 * or `#/paths/~1orders/get` into its source description name and JSON pointer.
 */
function parseOperationPathRef({
  expr,
  doc,
  defaultSourceName,
}: {
  expr: string
  doc: ArazzoDocument
  defaultSourceName: string
}): { sourceName: string; pointer: string } | null {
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

  const matchedSource = doc.sourceDescriptions?.find((src) => src.url === urlPart)
  return matchedSource ? { sourceName: matchedSource.name, pointer } : null
}

function findMatchingOasOperation(oasInput: ast.InputNode, targetId: string): ast.HttpOperationNode | undefined {
  const exact = oasInput.operations.find((op) => op.operationId === targetId)
  if (exact && ast.http.isOperation(exact)) return exact
  const insensitive = oasInput.operations.find((op) => op.operationId.toLowerCase() === targetId.toLowerCase())
  return insensitive && ast.http.isOperation(insensitive) ? insensitive : undefined
}

export function resolveOasStepTarget({
  workflow,
  step,
  stepPointer,
  doc,
  defaultOasSourceName,
  knownOasNames,
  oasSources,
}: {
  workflow: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  doc: ArazzoDocument
  defaultOasSourceName: string
  knownOasNames: ReadonlySet<string>
  oasSources: ReadonlyMap<string, OasSourceEntry>
}): { targetSourceName: string; oasSource: OasSourceEntry; targetOperation: ast.HttpOperationNode } {
  let targetSourceName = ''
  let oasSource: OasSourceEntry | undefined
  let targetOperation: ast.HttpOperationNode | undefined

  if (step.operationId) {
    const { sourceName, targetId } = parseOperationRef({ expr: step.operationId, defaultSourceName: defaultOasSourceName, knownSources: knownOasNames })
    targetSourceName = sourceName
    oasSource = oasSources.get(sourceName)
    targetOperation = oasSource ? findMatchingOasOperation(oasSource.input, targetId) : undefined
  } else if (step.operationPath) {
    const parsedPath = parseOperationPathRef({ expr: step.operationPath, doc, defaultSourceName: defaultOasSourceName })
    if (parsedPath) {
      const decodedPointer = safeDecodePointer(parsedPath.pointer)
      targetSourceName = parsedPath.sourceName
      oasSource = oasSources.get(parsedPath.sourceName)
      const matched = oasSource?.input.operations.find((op) => op.pointer === parsedPath.pointer || op.pointer === decodedPointer)
      targetOperation = matched && ast.http.isOperation(matched) ? matched : undefined
    }
  } else {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidSpec,
      severity: 'error',
      message: `Step '${step.stepId}' in workflow '${workflow.workflowId}' must specify operationId, operationPath, or workflowId.`,
      help: 'Set `operationId`, `operationPath`, or `workflowId` on the step.',
      location: { kind: 'operation', pointer: stepPointer },
    })
  }

  if (!oasSource || !targetOperation) {
    const refLabel = step.operationId ?? step.operationPath ?? ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.refNotFound,
      severity: 'error',
      message: `Step '${step.stepId}' could not resolve OpenAPI operation '${refLabel}'.`,
      help: 'Verify the `sourceDescriptions` name and target `operationId` or `operationPath`.',
      location: { kind: 'operation', pointer: stepPointer },
    })
  }

  return { targetSourceName, oasSource, targetOperation }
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

function collectStepIssues({
  workflow,
  workflowIndex,
  stepIds,
  issues,
}: {
  workflow: ArazzoWorkflow
  workflowIndex: number
  stepIds: ReadonlySet<string>
  issues: Array<SpecIssue>
}): void {
  const seenSteps = new Set<string>()

  for (const [stepIndex, step] of (workflow.steps ?? []).entries()) {
    const pointer = `#/workflows/${workflowIndex}/steps/${stepIndex}`
    if (!step.stepId) {
      issues.push({
        message: `workflows[${workflowIndex}].steps[${stepIndex}] is missing a \`stepId\`.`,
        help: 'Set a unique `stepId` on every step.',
        pointer,
      })
    } else if (seenSteps.has(step.stepId)) {
      issues.push({
        message: `Duplicate stepId "${step.stepId}" in workflow "${workflow.workflowId}".`,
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
  workflow,
  workflowIndex,
  allWorkflowIds,
  knownArazzoNames,
  arazzoSources,
  issues,
}: {
  workflow: ArazzoWorkflow
  workflowIndex: number
  allWorkflowIds: ReadonlySet<string>
  knownArazzoNames: ReadonlySet<string>
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
  issues: Array<SpecIssue>
}): void {
  for (const dep of workflow.dependsOn ?? []) {
    const { sourceName, targetId } = parseOperationRef({ expr: dep, defaultSourceName: '', knownSources: knownArazzoNames })
    const exists = sourceName ? Boolean(arazzoSources.get(sourceName)?.bundle.workflowOutputSchemas.has(targetId)) : allWorkflowIds.has(targetId)
    if (!exists) {
      issues.push({
        message: `Workflow "${workflow.workflowId}" dependsOn unknown workflow "${dep}".`,
        help: 'Reference an existing local or sourceDescriptions workflowId in `dependsOn`.',
        pointer: `#/workflows/${workflowIndex}/dependsOn`,
      })
    }
  }
}

function collectWorkflowIssues({
  doc,
  arazzoSources,
  issues,
}: {
  doc: ArazzoDocument
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
  issues: Array<SpecIssue>
}): void {
  const seenWorkflows = new Set<string>()
  const allWorkflowIds = new Set(doc.workflows.map((workflow) => workflow.workflowId).filter(Boolean))
  const knownArazzoNames = new Set(arazzoSources.keys())

  for (const [workflowIndex, workflow] of doc.workflows.entries()) {
    if (!workflow.workflowId) {
      issues.push({
        message: `workflows[${workflowIndex}] is missing a \`workflowId\`.`,
        help: 'Set a unique `workflowId` on every workflow.',
        pointer: `#/workflows/${workflowIndex}`,
      })
    } else if (seenWorkflows.has(workflow.workflowId)) {
      issues.push({
        message: `Duplicate workflowId "${workflow.workflowId}".`,
        help: 'Give each workflow in the document a unique `workflowId`.',
        pointer: `#/workflows/${workflowIndex}/workflowId`,
      })
    } else {
      seenWorkflows.add(workflow.workflowId)
    }

    collectDependsOnIssues({ workflow, workflowIndex, allWorkflowIds, knownArazzoNames, arazzoSources, issues })
    const stepIds = new Set((workflow.steps ?? []).map((step) => step.stepId).filter(Boolean))
    collectGotoIssues({
      actions: [...(workflow.successActions ?? []), ...(workflow.failureActions ?? [])],
      stepIds,
      ownerLabel: `workflow "${workflow.workflowId}"`,
      pointer: `#/workflows/${workflowIndex}`,
      issues,
    })
    collectStepIssues({ workflow, workflowIndex, stepIds, issues })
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

/**
 * Collects document metadata and `sourceDescriptions` issues before loading external specs.
 */
export function collectPreLoadIssues(doc: ArazzoDocument): Array<SpecIssue> {
  const issues: Array<SpecIssue> = []
  if (typeof doc.info.title !== 'string' || doc.info.title.trim() === '') {
    issues.push({ message: 'Arazzo document `info.title` should be a non-empty string.', help: 'Set `info.title`.', pointer: '#/info/title' })
  }
  if (typeof doc.info.version !== 'string' || doc.info.version.trim() === '') {
    issues.push({ message: 'Arazzo document `info.version` should be a non-empty string.', help: 'Set `info.version`.', pointer: '#/info/version' })
  }
  collectSourceDescriptionIssues(doc, issues)
  return issues
}

/**
 * Collects structural issues in an Arazzo document without building AST schemas or operations.
 */
export function collectSpecIssues({
  doc,
  arazzoSources,
  skipPreLoad = false,
}: {
  doc: ArazzoDocument
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
  skipPreLoad?: boolean
}): Array<SpecIssue> {
  const issues = skipPreLoad ? [] : collectPreLoadIssues(doc)
  collectWorkflowIssues({ doc, arazzoSources, issues })
  return issues
}

export type BundleLookup = {
  knownOasNames: Set<string>
  knownArazzoNames: Set<string>
  defaultOasSourceName: string
  defaultArazzoSourceName: string
  workflowIndexById: Map<string, number>
}

export function createBundleLookup({
  doc,
  oasSources,
  arazzoSources,
}: {
  doc: ArazzoDocument
  oasSources: ReadonlyMap<string, OasSourceEntry>
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
}): BundleLookup {
  const workflowIndexById = new Map<string, number>()
  doc.workflows.forEach((workflow, index) => {
    if (workflow.workflowId && !workflowIndexById.has(workflow.workflowId)) {
      workflowIndexById.set(workflow.workflowId, index)
    }
  })
  return {
    knownOasNames: new Set(oasSources.keys()),
    knownArazzoNames: new Set(arazzoSources.keys()),
    defaultOasSourceName: doc.sourceDescriptions?.find((src) => src.type === 'openapi')?.name ?? '',
    defaultArazzoSourceName: doc.sourceDescriptions?.find((src) => src.type === 'arazzo')?.name ?? '',
    workflowIndexById,
  }
}

export type SubWorkflowTarget =
  | { kind: 'local'; workflowIndex: number; targetId: string }
  | { kind: 'remote'; sourceName: string; entry: ArazzoSourceEntry; targetId: string; outputs: Map<string, ast.SchemaNode> }

export function resolveSubWorkflowTarget({
  workflow,
  step,
  stepPointer,
  lookup,
  arazzoSources,
}: {
  workflow: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  lookup: Pick<BundleLookup, 'knownArazzoNames' | 'workflowIndexById' | 'defaultArazzoSourceName'>
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
}): SubWorkflowTarget {
  const subRef = step.workflowId!
  const { sourceName, targetId } = parseOperationRef({ expr: subRef, defaultSourceName: '', knownSources: lookup.knownArazzoNames })

  if (!sourceName && lookup.workflowIndexById.has(targetId)) {
    return { kind: 'local', workflowIndex: lookup.workflowIndexById.get(targetId)!, targetId }
  }

  const resolvedName = sourceName || lookup.defaultArazzoSourceName
  const entry = resolvedName ? arazzoSources.get(resolvedName) : undefined
  const outputs = entry?.bundle.workflowOutputSchemas.get(targetId)
  if (entry && outputs) {
    return { kind: 'remote', sourceName: resolvedName, entry, targetId, outputs }
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.refNotFound,
    severity: 'error',
    message: `Workflow '${workflow.workflowId}' step '${step.stepId}' references unknown sub-workflow '${subRef}'.`,
    help: 'Check that the `workflowId` exists in this document or in a referenced `arazzo` entry under `sourceDescriptions`.',
    location: { kind: 'operation', pointer: stepPointer },
  })
}

export function assertNotCyclicWorkflow({
  visiting,
  workflowId,
  workflowIndex,
}: {
  visiting: ReadonlySet<string>
  workflowId: string | undefined
  workflowIndex: number
}): void {
  if (!workflowId || !visiting.has(workflowId)) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidSpec,
    severity: 'error',
    message: `Circular sub-workflow reference involving "${workflowId}".`,
    help: 'Break the recursive `workflowId` loop between workflows.',
    location: { kind: 'operation', pointer: `#/workflows/${workflowIndex}` },
  })
}

function validateStepTarget({
  workflow,
  workflowIndex,
  step,
  stepIndex,
  doc,
  lookup,
  arazzoSources,
  oasSources,
  onLocalWorkflow,
}: {
  workflow: ArazzoWorkflow
  workflowIndex: number
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepIndex: number
  doc: ArazzoDocument
  lookup: BundleLookup
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
  oasSources: ReadonlyMap<string, OasSourceEntry>
  onLocalWorkflow: (workflowIndex: number) => void
}): { refError?: InstanceType<typeof Diagnostics.Error>; issue?: SpecIssue } {
  const stepPointer = `#/workflows/${workflowIndex}/steps/${stepIndex}`
  try {
    if (step.workflowId) {
      const target = resolveSubWorkflowTarget({ workflow, step, stepPointer, lookup, arazzoSources })
      if (target.kind === 'local') onLocalWorkflow(target.workflowIndex)
    } else {
      resolveOasStepTarget({
        workflow,
        step,
        stepPointer,
        doc,
        defaultOasSourceName: lookup.defaultOasSourceName,
        knownOasNames: lookup.knownOasNames,
        oasSources,
      })
    }
    return {}
  } catch (error) {
    if (!Diagnostics.isError(error) || error.diagnostic.code !== Diagnostics.code.refNotFound) {
      throw error
    }
    return {
      refError: error,
      issue: {
        message: error.diagnostic.message,
        help: error.diagnostic.help ?? 'Fix the broken operation or workflow reference.',
        pointer: stepPointer,
      },
    }
  }
}

/**
 * Validates every workflow's structure, cycles, and step targets without constructing AST nodes.
 */
export function validateBundleWorkflows({
  doc,
  oasSources,
  arazzoSources,
  priorIssues = [],
}: {
  doc: ArazzoDocument
  oasSources: ReadonlyMap<string, OasSourceEntry>
  arazzoSources: ReadonlyMap<string, ArazzoSourceEntry>
  priorIssues?: ReadonlyArray<SpecIssue>
}): Array<SpecIssue> {
  const structuralIssues = [...priorIssues, ...collectSpecIssues({ doc, arazzoSources, skipPreLoad: true })]
  const refIssues: Array<SpecIssue> = []
  let firstRefError: InstanceType<typeof Diagnostics.Error> | undefined

  const lookup = createBundleLookup({ doc, oasSources, arazzoSources })
  const validated = new Set<number>()
  const visiting = new Set<string>()

  const checkWorkflow = (workflowIndex: number): void => {
    if (validated.has(workflowIndex)) return
    const workflow = doc.workflows[workflowIndex]!
    assertNotCyclicWorkflow({ visiting, workflowId: workflow.workflowId, workflowIndex })
    if (workflow.workflowId) visiting.add(workflow.workflowId)
    try {
      for (const [stepIndex, step] of (workflow.steps ?? []).entries()) {
        const res = validateStepTarget({
          workflow,
          workflowIndex,
          step,
          stepIndex,
          doc,
          lookup,
          arazzoSources,
          oasSources,
          onLocalWorkflow: checkWorkflow,
        })
        if (res.refError) firstRefError ??= res.refError
        if (res.issue) refIssues.push(res.issue)
      }
      validated.add(workflowIndex)
    } finally {
      if (workflow.workflowId) visiting.delete(workflow.workflowId)
    }
  }

  for (let i = 0; i < doc.workflows.length; i += 1) checkWorkflow(i)
  if (structuralIssues.length === 0 && refIssues.length === 1 && firstRefError) {
    throw firstRefError
  }
  return [...structuralIssues, ...refIssues]
}
