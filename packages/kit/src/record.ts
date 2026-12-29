import type { Memo } from '@kubb/core'
import type { Resolver } from './resolver/resolver.ts'
import { slot } from './slot.ts'
import type { RegisteredTemplate, VisitState } from './visitor.ts'

/**
 * What other plugins may read from one plugin during a build: its resolver, its templates, and what its walk kept.
 */
export type PluginRecord = {
  resolver: Resolver
  templates: Array<RegisteredTemplate>
  // Set when the walk starts, for a plugin with templates.
  state?: VisitState
}

/**
 * The record of each plugin of this build, by plugin name. They sit in the build's memo, so every copy of kit that a
 * plugin loads reads the same ones.
 */
export function pluginRecords(memo: Memo): Map<string, PluginRecord> {
  return memo(slot.records, () => new Map<string, PluginRecord>())
}
