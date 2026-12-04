import { toError } from '@internals/utils'
import { Diagnostics } from './diagnostics.ts'
import type { DiagnosticError } from './diagnostics.ts'
import type { Group, NormalizedPlugin, Output, Plugin } from './definePlugin.ts'
import { normalizeOutput } from './definePlugin.ts'

/**
 * The options bag a `NormalizedPlugin` starts with before a plugin refines it: a directory output
 * at the plugin root and empty filter lists.
 */
export const defaultPluginOptions = (): NormalizedPlugin['options'] => ({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })

/**
 * Fills in the `output`, `exclude`, and `override` a `NormalizedPlugin` needs from a plugin's raw
 * options, running `output` through `normalizeOutput`. Validates the filter lists first, so a bad
 * entry fails with `KUBB_INVALID_PLUGIN_OPTIONS` instead of a `TypeError`. Idempotent, so the driver
 * can apply it after `setOptions` has already run without disturbing an already-normalized bag.
 */
export function normalizePluginOptions(rawOptions: Plugin['options'], pluginName: string): NormalizedPlugin['options'] {
  const options: NormalizedPlugin['options'] = { ...defaultPluginOptions(), ...(rawOptions ?? {}) }
  assertPluginOptions({ options, pluginName })
  const group = 'group' in options ? (options.group as Group | null | undefined) : undefined
  options.output = normalizeOutput({ output: options.output, group, pluginName })
  // An override or a variant replaces `output` as a whole, so its `output` needs the same `mode` default.
  const normalizeEntry = <TEntry extends { options?: object }>(entry: TEntry): TEntry => {
    const entryOptions: { output?: Output; group?: Group | null } = entry.options ?? {}
    const { output } = entryOptions
    if (!output) return entry
    const entryGroup = 'group' in entryOptions ? entryOptions.group : group
    return { ...entry, options: { ...entryOptions, output: normalizeOutput({ output, group: entryGroup, pluginName }) } }
  }
  options.override = options.override?.map(normalizeEntry)
  options.variants = options.variants?.map((entry) => ({
    ...entry,
    variants: Object.fromEntries(Object.entries(entry.variants).map(([name, variant]) => [name, normalizeEntry(variant)])),
  }))
  return options
}

function invalidOptions({ pluginName, message, help, cause }: { pluginName: string; message: string; help: string; cause?: Error }): DiagnosticError {
  return new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    plugin: pluginName,
    message: `Plugin "${pluginName}" ${message}`,
    help,
    location: { kind: 'config' },
    cause,
  })
}

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` for a filter that is not an object, a pattern that is not a
 * valid regular expression, or a `variants` entry the `Variants` type does not allow.
 */
export function assertPluginOptions({ options, pluginName }: { options: NormalizedPlugin['options']; pluginName: string }): void {
  const { variants } = options
  const lists = { include: options.include, exclude: options.exclude, override: options.override, variants }
  for (const [option, filters] of Object.entries(lists)) {
    for (const filter of filters ?? []) assertFilter({ filter, option, pluginName })
  }
  for (const entry of variants ?? []) assertVariantsEntry({ entry, pluginName })
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Explains why a `variants` entry is invalid, or returns `undefined` when it is fine.
 */
function getVariantsProblem(entry: object): { message: string; help: string } | undefined {
  if ('type' in entry && entry.type === 'variant') {
    return {
      message: "uses `type: 'variant'`, which a `variants` entry cannot filter on.",
      help: "Filter on the node instead, such as `{ type: 'tag', pattern: 'pet' }`.",
    }
  }
  const names: unknown = 'variants' in entry ? entry.variants : undefined
  // Each variant is an object too, so `{ legacy: null }` fails here and not later with a `TypeError`.
  if (!isObject(names) || !Object.values(names).every(isObject)) {
    return {
      message: 'whose `variants` is not an object of variant objects.',
      help: "Give the entry the variants it adds, such as `{ type: 'tag', pattern: 'pet', variants: { error: {} } }`.",
    }
  }
  if (Object.hasOwn(names, 'default')) {
    return { message: 'names a variant `default`, which is the name of the plain output.', help: 'Rename the variant, such as `error` or `mock`.' }
  }
  return undefined
}

function assertVariantsEntry({ entry, pluginName }: { entry: object; pluginName: string }): void {
  const problem = getVariantsProblem(entry)
  if (!problem) return
  throw invalidOptions({ pluginName, message: `has a \`variants\` entry ${JSON.stringify(entry)} ${problem.message}`, help: problem.help })
}

function assertFilter({ filter, option, pluginName }: { filter: unknown; option: string; pluginName: string }): void {
  if (typeof filter !== 'object' || filter === null) {
    throw invalidOptions({
      pluginName,
      message: `has an \`${option}\` entry ${JSON.stringify(filter)} that is not a filter object.`,
      help: "Pass objects such as `{ type: 'tag', pattern: 'pet' }`.",
    })
  }
  if (!('pattern' in filter) || typeof filter.pattern !== 'string') return
  try {
    RegExp(filter.pattern)
  } catch (error) {
    const cause = toError(error)
    const type = 'type' in filter ? String(filter.type) : 'unknown'
    throw invalidOptions({
      pluginName,
      message: `has an invalid \`${option}\` pattern ${JSON.stringify(filter.pattern)} for type "${type}": ${cause.message}`,
      help: 'Fix the regular expression, or escape special characters such as `(` and `[` to match them literally.',
      cause,
    })
  }
}

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when a `plugins` entry is not a plugin object, such as a
 * factory passed without calling it.
 */
export function assertPluginEntry(entry: unknown, index: number): asserts entry is Plugin {
  if (typeof entry === 'object' && entry !== null) return

  const name = typeof entry === 'function' ? entry.name || 'pluginName' : undefined
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: name
      ? `plugins[${index}] is a function ("${name}"), not a plugin.`
      : `plugins[${index}] is ${entry === null ? 'null' : typeof entry}, not a plugin.`,
    help: name ? `Call it: ${name}()` : 'Pass the result of a plugin factory, for example `pluginTs()`, or remove the entry.',
    location: { kind: 'config' },
  })
}
