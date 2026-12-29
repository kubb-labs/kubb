import type { Macro } from '@kubb/ast'
import type { Plugin } from '@kubb/core'
import type { Resolver } from './resolver/resolver.ts'
import type { PrinterFactory } from './types.ts'
import type { RegisteredTemplate, VisitState } from './visitor.ts'

/**
 * What a plugin returned from `setup`, kept on its visitor for one build. Other plugins read it by plugin name, for the
 * resolver, the template kinds and the schemas the walk kept.
 */
export type PluginRecord = {
  resolver: Resolver
  macros: Array<Macro>
  templates: Array<RegisteredTemplate>
  printer: PrinterFactory | undefined
  // Set when the walk starts, for a plugin with templates.
  state?: VisitState
}

/**
 * The record of a plugin defined with kit's `defineExtension`, or `undefined` for any other plugin.
 */
export function readRecord(plugin: Plugin | undefined): PluginRecord | undefined {
  const { visitor } = (plugin ?? {}) as { visitor?: { record?: PluginRecord } }

  return visitor?.record
}
