import { toError } from '@internals/utils'
import { ast, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type DiagnosticLocation, reportAs } from '../diagnostics/diagnostics.ts'
import type { NormalizedPlugin, TemplateContext } from '../extension/plugin.ts'

/**
 * One plugin of a generation: its template context, its time and the error that stopped it.
 */
export type PluginState = {
  plugin: NormalizedPlugin
  context: TemplateContext
  /**
   * Milliseconds spent in this plugin so far, unrounded.
   */
  elapsedMs: number
  /**
   * What a step of this plugin threw. A failed plugin skips its remaining steps.
   */
  error: Error | undefined
  /**
   * The node a template crashed on, so the diagnostic can name it.
   */
  crashSite: CrashSite | undefined
}

export type CrashSite = { label: string; location?: DiagnosticLocation | undefined }

/**
 * Where a generator crashed: a label naming the node and, when the adapter set one, the node's
 * pointer into the input.
 */
function getCrashSite(node: SchemaNode | OperationNode): CrashSite {
  if (node.kind === ast.node.kinds.schema) {
    const label = node.name ? `schema "${node.name}"` : 'an inline schema'
    return { label, location: node.pointer ? { kind: 'schema', pointer: node.pointer } : undefined }
  }
  const label = node.method && node.path ? `operation "${node.operationId}" (${node.method.toUpperCase()} ${node.path})` : `operation "${node.operationId}"`
  return { label, location: node.pointer ? { kind: 'operation', pointer: node.pointer } : undefined }
}

/**
 * Runs one step of a plugin and adds its time to `state.elapsedMs`, also when the step throws. The walk takes turns
 * between plugins, so one start time per plugin would count the other plugins too. A plugin that failed in an earlier
 * step is skipped. A step that throws sets `state.error`, and `state.crashSite` when it was visiting `node`.
 */
export async function runStep({ state, step, node }: { state: PluginState; step: () => unknown; node?: SchemaNode | OperationNode }): Promise<void> {
  if (state.error) return
  const start = performance.now()
  try {
    await reportAs(state.plugin.name, step)
  } catch (caughtError) {
    state.error = toError(caughtError)
    if (node) state.crashSite = getCrashSite(node)
  } finally {
    state.elapsedMs += performance.now() - start
  }
}
