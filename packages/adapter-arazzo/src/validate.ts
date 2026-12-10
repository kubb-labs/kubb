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

export type SubArazzoSourceEntry = {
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
  wf,
  step,
  stepPointer,
  doc,
  defaultOasSourceName,
  knownOasNames,
  oasSources,
}: {
  wf: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  doc: ArazzoDocument
  defaultOasSourceName: string
  knownOasNames: ReadonlySet<string>
  oasSources: ReadonlyMap<string, OasSourceEntry>
}): { targetSourceName: string; oasSource: OasSourceEntry; targetOp: ast.HttpOperationNode } {
  let targetSourceName = ''
  let oasSource: OasSourceEntry | undefined
  let targetOp: ast.HttpOperationNode | undefined

  if (step.operationId) {
    const { sourceName, targetId } = parseOperationRef({ expr: step.operationId, defaultSourceName: defaultOasSourceName, knownSources: knownOasNames })
    targetSourceName = sourceName
    oasSource = oasSources.get(sourceName)
    targetOp = oasSource ? findMatchingOasOperation(oasSource.input, targetId) : undefined
  } else if (step.operationPath) {
    const parsedPath = parseOperationPathRef({ expr: step.operationPath, doc, defaultSourceName: defaultOasSourceName })
    if (parsedPath) {
      const decodedPointer = safeDecodePointer(parsedPath.pointer)
      targetSourceName = parsedPath.sourceName
      oasSource = oasSources.get(parsedPath.sourceName)
      const matched = oasSource?.input.operations.find((op) => op.pointer === parsedPath.pointer || op.pointer === decodedPointer)
      targetOp = matched && ast.http.isOperation(matched) ? matched : undefined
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
  wf,
  wfIndex,
  stepIds,
  issues,
}: {
  wf: ArazzoWorkflow
  wfIndex: number
  stepIds: ReadonlySet<string>
  issues: Array<SpecIssue>
}): void {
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
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  issues: Array<SpecIssue>
}): void {
  for (const dep of wf.dependsOn ?? []) {
    const { sourceName, targetId } = parseOperationRef({ expr: dep, defaultSourceName: '', knownSources: knownSubs })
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

function collectWorkflowIssues({
  doc,
  subArazzoSources,
  issues,
}: {
  doc: ArazzoDocument
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  issues: Array<SpecIssue>
}): void {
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
    collectStepIssues({ wf, wfIndex, stepIds, issues })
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
  subArazzoSources,
  skipPreLoad = false,
}: {
  doc: ArazzoDocument
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  skipPreLoad?: boolean
}): Array<SpecIssue> {
  const issues = skipPreLoad ? [] : collectPreLoadIssues(doc)
  collectWorkflowIssues({ doc, subArazzoSources, issues })
  return issues
}

export type BundleLookup = {
  knownOasNames: Set<string>
  knownSubArazzoNames: Set<string>
  defaultOasSourceName: string
  defaultArazzoSourceName: string
  workflowIndexById: Map<string, number>
}

export function createBundleLookup({
  doc,
  oasSources,
  subArazzoSources,
}: {
  doc: ArazzoDocument
  oasSources: ReadonlyMap<string, OasSourceEntry>
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
}): BundleLookup {
  const workflowIndexById = new Map<string, number>()
  doc.workflows.forEach((wf, index) => {
    if (wf.workflowId && !workflowIndexById.has(wf.workflowId)) {
      workflowIndexById.set(wf.workflowId, index)
    }
  })
  return {
    knownOasNames: new Set(oasSources.keys()),
    knownSubArazzoNames: new Set(subArazzoSources.keys()),
    defaultOasSourceName: doc.sourceDescriptions?.find((src) => src.type === 'openapi')?.name ?? '',
    defaultArazzoSourceName: doc.sourceDescriptions?.find((src) => src.type === 'arazzo')?.name ?? '',
    workflowIndexById,
  }
}

export type SubWorkflowTarget =
  | { kind: 'local'; wfIndex: number; targetId: string }
  | { kind: 'remote'; sourceName: string; entry: SubArazzoSourceEntry; targetId: string; outputs: Map<string, ast.SchemaNode> }

export function resolveSubWorkflowTarget({
  wf,
  step,
  stepPointer,
  lookup,
  subArazzoSources,
}: {
  wf: ArazzoWorkflow
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepPointer: string
  lookup: Pick<BundleLookup, 'knownSubArazzoNames' | 'workflowIndexById' | 'defaultArazzoSourceName'>
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
}): SubWorkflowTarget {
  const subRef = step.workflowId!
  const { sourceName, targetId } = parseOperationRef({ expr: subRef, defaultSourceName: '', knownSources: lookup.knownSubArazzoNames })

  if (!sourceName && lookup.workflowIndexById.has(targetId)) {
    return { kind: 'local', wfIndex: lookup.workflowIndexById.get(targetId)!, targetId }
  }

  const resolvedName = sourceName || lookup.defaultArazzoSourceName
  const entry = resolvedName ? subArazzoSources.get(resolvedName) : undefined
  const outputs = entry?.bundle.workflowOutputSchemas.get(targetId)
  if (entry && outputs) {
    return { kind: 'remote', sourceName: resolvedName, entry, targetId, outputs }
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.refNotFound,
    severity: 'error',
    message: `Workflow '${wf.workflowId}' step '${step.stepId}' references unknown sub-workflow '${subRef}'.`,
    help: 'Check that the `workflowId` exists in this document or in a referenced `arazzo` entry under `sourceDescriptions`.',
    location: { kind: 'operation', pointer: stepPointer },
  })
}

export function assertNotCyclicWorkflow({
  visiting,
  workflowId,
  wfIndex,
}: {
  visiting: ReadonlySet<string>
  workflowId: string | undefined
  wfIndex: number
}): void {
  if (!workflowId || !visiting.has(workflowId)) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidSpec,
    severity: 'error',
    message: `Circular sub-workflow reference involving "${workflowId}".`,
    help: 'Break the recursive `workflowId` loop between workflows.',
    location: { kind: 'operation', pointer: `#/workflows/${wfIndex}` },
  })
}

function validateStepTarget({
  wf,
  wfIndex,
  step,
  stepIndex,
  doc,
  lookup,
  subArazzoSources,
  oasSources,
  onLocalWorkflow,
}: {
  wf: ArazzoWorkflow
  wfIndex: number
  step: NonNullable<ArazzoWorkflow['steps']>[number]
  stepIndex: number
  doc: ArazzoDocument
  lookup: BundleLookup
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  oasSources: ReadonlyMap<string, OasSourceEntry>
  onLocalWorkflow: (wfIndex: number) => void
}): { refError?: InstanceType<typeof Diagnostics.Error>; issue?: SpecIssue } {
  const stepPointer = `#/workflows/${wfIndex}/steps/${stepIndex}`
  try {
    if (step.workflowId) {
      const target = resolveSubWorkflowTarget({ wf, step, stepPointer, lookup, subArazzoSources })
      if (target.kind === 'local') onLocalWorkflow(target.wfIndex)
    } else {
      resolveOasStepTarget({
        wf,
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
  subArazzoSources,
  priorIssues = [],
}: {
  doc: ArazzoDocument
  oasSources: ReadonlyMap<string, OasSourceEntry>
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  priorIssues?: ReadonlyArray<SpecIssue>
}): Array<SpecIssue> {
  const structuralIssues = [...priorIssues, ...collectSpecIssues({ doc, subArazzoSources, skipPreLoad: true })]
  const refIssues: Array<SpecIssue> = []
  let firstRefError: InstanceType<typeof Diagnostics.Error> | undefined

  const lookup = createBundleLookup({ doc, oasSources, subArazzoSources })
  const validated = new Set<number>()
  const visiting = new Set<string>()

  const checkWorkflow = (wfIndex: number): void => {
    if (validated.has(wfIndex)) return
    const wf = doc.workflows[wfIndex]!
    assertNotCyclicWorkflow({ visiting, workflowId: wf.workflowId, wfIndex })
    if (wf.workflowId) visiting.add(wf.workflowId)
    try {
      for (const [stepIndex, step] of (wf.steps ?? []).entries()) {
        const res = validateStepTarget({ wf, wfIndex, step, stepIndex, doc, lookup, subArazzoSources, oasSources, onLocalWorkflow: checkWorkflow })
        if (res.refError) firstRefError ??= res.refError
        if (res.issue) refIssues.push(res.issue)
      }
      validated.add(wfIndex)
    } finally {
      if (wf.workflowId) visiting.delete(wf.workflowId)
    }
  }

  for (let i = 0; i < doc.workflows.length; i += 1) checkWorkflow(i)
  if (structuralIssues.length === 0 && refIssues.length === 1 && firstRefError) {
    throw firstRefError
  }
  return [...structuralIssues, ...refIssues]
}
