import { isRecord, toError } from '@internals/utils'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { DiagnosticError } from '../diagnostics/diagnostics.ts'
import type { Plugin, NormalizedPlugin } from './plugin.ts'
import type { Group, Output } from './plugin-output.ts'
import { normalizeOutput } from './plugin-output.ts'
import { checkCompatibility, checkDependencies, type ExtensionKind, resolveMeta } from './extension.ts'
import type { Config } from '../config/config.ts'

/**
 * Name of the `@kubb/plugin-barrel` plugin of Kubb 5.
 */
const BARREL_PLUGIN_NAME = 'plugin-barrel'

/**
 * The options bag a `NormalizedPlugin` starts with before a plugin refines it: a directory output
 * at the plugin root and empty filter lists.
 */
const defaultPluginOptions = (): NormalizedPlugin['options'] => ({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })

/**
 * Fills in the `output`, `exclude`, and `override` a `NormalizedPlugin` needs from a plugin's raw
 * options, running `output` through `normalizeOutput`.
 */
export function normalizePluginOptions(rawOptions: Plugin['options'], pluginName: string): NormalizedPlugin['options'] {
  const defaults = defaultPluginOptions()
  const raw: Partial<NormalizedPlugin['options']> & { group?: Group | undefined } = rawOptions ?? {}
  // An option set to `undefined` keeps its default, as a left out one does.
  const options: NormalizedPlugin['options'] = {
    ...raw,
    output: raw.output ?? defaults.output,
    exclude: raw.exclude ?? defaults.exclude,
    override: raw.override ?? defaults.override,
  }
  const { group } = raw
  options.output = normalizeOutput({ output: options.output, group, pluginName })
  // An override replaces `output` as a whole, so its `output` needs the same `mode` default.
  options.override = options.override.map((entry) => {
    const entryOptions: { output?: Output | undefined; group?: Group | undefined } = entry.options
    const { output } = entryOptions
    if (!output) return entry
    // An override that sets `group`, also to `undefined`, replaces the plugin's.
    const entryGroup = 'group' in entryOptions ? entryOptions.group : group
    return { ...entry, options: { ...entry.options, output: normalizeOutput({ output, group: entryGroup, pluginName }) } }
  })
  assertFilterPatterns({ options, pluginName })
  return options
}

// Throws `KUBB_INVALID_PLUGIN_OPTIONS` for a filter that is not an object or whose pattern is not a valid regular expression, before the walk.
function assertFilterPatterns({ options, pluginName }: { options: NormalizedPlugin['options']; pluginName: string }): void {
  const lists = { include: options.include, exclude: options.exclude, override: options.override }
  for (const [option, filters] of Object.entries(lists)) {
    for (const filter of filters ?? []) assertFilter({ filter, option, pluginName })
  }
}

function assertFilter({ filter, option, pluginName }: { filter: unknown; option: string; pluginName: string }): void {
  const invalid = ({ message, help, cause }: { message: string; help: string; cause?: Error | undefined }) =>
    new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      plugin: pluginName,
      message: `Plugin "${pluginName}" ${message}`,
      help,
      location: { kind: 'config' },
      cause,
    })
  if (typeof filter !== 'object' || filter === null) {
    throw invalid({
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
    throw invalid({
      message: `has an invalid \`${option}\` pattern ${JSON.stringify(filter.pattern)} for type "${type}": ${cause.message}`,
      help: 'Fix the regular expression, or escape special characters such as `(` and `[` to match them literally.',
      cause,
    })
  }
}

const exampleFactory: Record<ExtensionKind, string> = { plugin: 'pluginTs()', adapter: 'adapterOas()' }

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when an extension in the config is not an object, such as a
 * factory passed without calling it.
 */
function assertExtension({ extension, kind, path }: { extension: unknown; kind: ExtensionKind; path: string }): void {
  if (typeof extension === 'object' && extension !== null) return

  const expected = kind === 'adapter' ? 'an adapter' : `a ${kind}`
  // A factory of `defineExtension` has an internal function name, so the user knows it by the name in its `meta`.
  const meta: unknown = typeof extension === 'function' ? Reflect.get(extension, 'meta') : undefined
  const factory = isRecord(meta) && typeof meta.name === 'string' ? meta.name : undefined
  if (factory) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `${path} is the factory of "${factory}", not ${expected}.`,
      help: `Call the factory, such as \`${exampleFactory[kind]}\`.`,
      location: { kind: 'config' },
    })
  }

  const name = typeof extension === 'function' ? extension.name || `${kind}Name` : undefined
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: name ? `${path} is a function ("${name}"), not ${expected}.` : `${path} is ${extension === null ? 'null' : typeof extension}, not ${expected}.`,
    help: name ? `Call it: ${name}()` : `Pass the result of ${expected} factory, for example \`${exampleFactory[kind]}\`, or remove the entry.`,
    location: { kind: 'config' },
  })
}

/**
 * Orders plugins so every dependency runs before its dependents (Kahn's algorithm), with
 * declaration order as the tiebreak.
 * A pairwise `Array.sort` comparator cannot do this: dependency relations are not transitive
 * at the comparator level, so a chain where A depends on B and B depends on C could come out
 * wrong when A and C are never compared directly. Dependencies on plugins missing from the
 * config are ignored here and surface later through `requirePlugin`.
 */
function sortPlugins(plugins: Array<NormalizedPlugin>): Array<NormalizedPlugin> {
  const queue = [...plugins]
  const names = new Set(queue.map((plugin) => plugin.name))
  const blockedBy = new Map(
    queue.map((plugin) => {
      const dependencies = Array.isArray(plugin.dependencies) ? plugin.dependencies : Object.keys(plugin.dependencies ?? {})
      return [plugin.name, new Set(dependencies.filter((name) => names.has(name) && name !== plugin.name))]
    }),
  )

  // One plugin leaves `queue` per pass, so iterating once per plugin drains it. Each pass takes
  // the lowest-index plugin with no remaining blockers, preserving declaration order.
  const sorted: Array<NormalizedPlugin> = []
  for (const _ of plugins) {
    const index = queue.findIndex((plugin) => blockedBy.get(plugin.name)?.size === 0)
    if (index === -1) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidPluginOptions,
        severity: 'error',
        message: `Plugin dependencies form a cycle: ${queue.map((plugin) => plugin.name).join(' → ')}.`,
        help: 'Remove one of the `dependencies` entries so the plugins can be ordered.',
        location: { kind: 'config' },
      })
    }

    const [plugin] = queue.splice(index, 1)
    if (!plugin) break

    sorted.push(plugin)
    for (const blockers of blockedBy.values()) blockers.delete(plugin.name)
  }

  return sorted
}

/**
 * Checks the adapter's `meta.compatibility`, then normalizes, checks and orders every configured plugin.
 * A plugin that another lists as a dependency runs first.
 */
export function resolvePlugins(config: Config): Array<NormalizedPlugin> {
  const { adapter } = config
  if (adapter) {
    assertExtension({ extension: adapter, kind: 'adapter', path: 'adapter' })
    checkCompatibility(resolveMeta(adapter), 'adapter')
  }

  // Plugins are keyed by name, so a second entry with the same name would silently replace the first.
  const names = new Set<string>()
  const normalized = sortPlugins(
    config.plugins.flatMap((rawPlugin, index) => {
      assertExtension({ extension: rawPlugin, kind: 'plugin', path: `plugins[${index}]` })
      const meta = resolveMeta(rawPlugin)
      // Core writes the barrels, so `pluginBarrel()` of Kubb 5 has nothing left to do. Skipping it keeps one config
      // valid on Kubb 5 and Kubb 6.
      if (meta.name === BARREL_PLUGIN_NAME) return []
      checkCompatibility(meta)

      if (names.has(meta.name)) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.invalidPluginOptions,
          severity: 'error',
          message: `Plugin "${meta.name}" appears twice in \`plugins\`.`,
          help: 'Remove the duplicate, or merge its options.',
          location: { kind: 'config' },
        })
      }
      names.add(meta.name)
      // Only a plugin built for Kubb 5 has listeners here. Ignoring them would drop what the plugin did in them without a word.
      if ('hooks' in rawPlugin && isRecord(rawPlugin.hooks) && Object.values(rawPlugin.hooks).some(Boolean)) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.invalidPluginOptions,
          severity: 'error',
          message: `Plugin "${meta.name}" has \`hooks\`, so it was built for Kubb 5.`,
          help: `Install a version of "${meta.name}" that supports Kubb 6. In your own plugin, move the listeners to \`finalize\`.`,
          location: { kind: 'config' },
        })
      }
      const normalizedPlugin: NormalizedPlugin = {
        name: meta.name,
        meta,
        dependencies: typeof rawPlugin.dependencies === 'function' ? rawPlugin.dependencies(rawPlugin.options ?? {}, { config }) : rawPlugin.dependencies,
        ...(rawPlugin.setup && { setup: rawPlugin.setup }),
        renderer: rawPlugin.renderer,
        // `rawPlugin.options` is the user-supplied shape. `setupPlugins` fills in the normalized
        // `output`/`exclude`/`override` bag, once `setup` returned the resolved options.
        options: (rawPlugin.options ?? defaultPluginOptions()) as NormalizedPlugin['options'],
      }
      return [normalizedPlugin]
    }),
  )

  const byName = new Map(normalized.map((plugin) => [plugin.name, plugin]))
  for (const plugin of normalized) {
    checkDependencies({ name: plugin.name, dependencies: plugin.dependencies, plugins: byName })
  }

  return normalized
}

/** The `KUBB_PLUGIN_NOT_FOUND` error `requirePlugin` throws, naming the plugin that needed it. */
export function pluginNotFoundError({ pluginName, requiredBy }: { pluginName: string; requiredBy?: string | undefined }): DiagnosticError {
  const by = requiredBy ? ` by "${requiredBy}"` : ''
  const help = requiredBy ? ` (required by "${requiredBy}")` : ''
  // In Kubb 5 a plugin could read a shared name such as `types`. A plugin name has the `plugin-` prefix by convention.
  const isSharedName = requiredBy && !pluginName.includes('plugin-')

  return new Diagnostics.Error({
    code: Diagnostics.code.pluginNotFound,
    severity: 'error',
    message: isSharedName
      ? `"${requiredBy}" needs "${pluginName}", which is not a plugin in your Kubb config.`
      : `Plugin "${pluginName}" is required${by} but not found. Make sure it is included in your Kubb config.`,
    help: isSharedName
      ? `Update "${requiredBy}" to a version that supports Kubb 6, where plugins no longer share a resolver under a name such as "types". If "${pluginName}" is a plugin, add it to the \`plugins\` array in kubb.config.ts.`
      : `Add "${pluginName}" to the \`plugins\` array in kubb.config.ts${help}, or remove the dependency on it.`,
    location: { kind: 'config' },
    ...(requiredBy ? { plugin: requiredBy } : {}),
  })
}
