import type { FileNode } from '@kubb/ast'
import { satisfies } from 'verkit'
import { version as kubbVersion } from '../package.json'
import { withContext } from './composables.ts'
import { Diagnostics } from './diagnostics.ts'
import type { AdapterFactory, AdapterType } from './adapter.ts'
import { type AdapterDefinition, createAdapter, defineParser, type ParserBuildDefinition, type ParserDefinition, type ParserFactory } from './deprecated.ts'
import type { Plugin, PluginDefinition, PluginFactory, PluginType, PluginName } from './plugin.ts'
import type { Config } from './types.ts'

/**
 * What an extension extends: a plugin generates code, and an adapter reads the input.
 */
export type ExtensionKind = 'plugin' | 'adapter'

/**
 * Identity and registry data for an extension. Kubb reads `name` and `compatibility` at runtime.
 * Studio, the kubb.dev registry, and the docs read the rest.
 */
export type ExtensionMeta<TName extends string = string> = {
  /**
   * Unique name, such as `'plugin-ts'`. Becomes the plugin's `name`.
   */
  name: TName
  /**
   * Package version. Dependents check their `version` range against it.
   */
  version?: string
  displayName?: string
  /**
   * One-sentence summary of what the extension generates or does.
   */
  description?: string
  category?: string
  icon?: { light: string; dark?: string }
  /** HTTPS image or video URLs. */
  media?: Array<string>
  tags?: Array<string>
  /**
   * Semver ranges the extension supports. A mismatch fails the run with `KUBB_INCOMPATIBLE_EXTENSION`.
   */
  compatibility?: {
    kubb?: string
    node?: string
  }
  docs?: string
  /** Issue tracker URL. Kubb prints it when the extension crashes, so users report the bug to its maintainers. */
  issues?: string
}

/**
 * An extension's identity: `meta`, a `name`, or both. `name` is deprecated in favor of `meta.name`.
 */
export type ExtensionNamed = { name?: string; meta?: ExtensionMeta }

/**
 * Returns `meta`, or `{ name }` for an extension that only sets the deprecated `name`. Throws `KUBB_INVALID_PLUGIN_OPTIONS` when it has neither.
 */
export function resolveMeta(extension: ExtensionNamed): ExtensionMeta {
  const { name, meta } = extension
  if (meta) return meta
  if (name) return { name }

  const keys = Object.keys(extension)
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: `An extension has neither \`meta.name\` nor \`name\`. Received keys: ${keys.length ? keys.join(', ') : 'none'}.`,
    help: 'Set `meta: { name }` on the extension.',
    location: { kind: 'config' },
  })
}

/**
 * Sets how Kubb checks one entry in a `dependencies` record.
 */
export type ExtensionDependency = {
  /**
   * Semver range the dependency's `meta.version` must satisfy. Skipped when the dependency has no `meta.version`.
   */
  version?: string
  /**
   * When `true`, Kubb skips the entry if the plugin is missing, but still checks `version` on an installed one.
   * Otherwise a missing plugin fails the run with `KUBB_MISSING_DEPENDENCY`.
   */
  optional?: boolean
}

/**
 * Plugins an extension builds on, keyed by name, or a function that picks them from the user's options.
 */
export type ExtensionDependencies<TOptions = object> =
  | ExtensionDependencyRecord
  // Method syntax keeps `options` bivariant, so a `Plugin<PluginTs>` still fits `Config['plugins']`.
  | { resolve(options: TOptions, kubb: { config: Config }): ExtensionDependencyRecord }['resolve']

/**
 * Maps each dependency's plugin name to how Kubb checks it.
 */
export type ExtensionDependencyRecord = Partial<Record<PluginName, ExtensionDependency>>

/**
 * Throws `KUBB_INCOMPATIBLE_EXTENSION` when the running Kubb or Node.js version is outside `meta.compatibility`.
 */
export function checkCompatibility(meta: ExtensionMeta, kind: ExtensionKind = 'plugin'): void {
  const checks = [
    // A canary build (`0.0.0-canary-<timestamp>`) is newer than every release, so no Kubb range applies to it.
    { target: 'Kubb', range: kubbVersion.startsWith('0.0.0-') ? undefined : meta.compatibility?.kubb, version: kubbVersion },
    { target: 'Node.js', range: meta.compatibility?.node, version: process.versions.node },
  ]

  for (const { target, range, version } of checks) {
    if (!range || satisfies(version, range, { includePrerelease: true })) continue

    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleExtension,
      severity: 'error',
      message: `"${meta.name}" requires ${target} ${range}, but ${version} is running.`,
      help: `Use a ${target} version that satisfies ${range}, or a version of "${meta.name}" that supports ${target} ${version}.`,
      location: { kind: 'config' },
      // `plugin` feeds the failed-plugin count.
      ...(kind === 'plugin' ? { plugin: meta.name } : {}),
    })
  }
}

/**
 * Throws `KUBB_MISSING_DEPENDENCY` for a missing required entry in a `dependencies` record, and
 * `KUBB_INCOMPATIBLE_DEPENDENCY` when an entry's `meta.version` is out of range. Arrays are not checked.
 */
export function checkDependencies({
  name,
  dependencies,
  plugins,
}: {
  name: string
  dependencies: Array<PluginName> | ExtensionDependencyRecord | undefined
  plugins: ReadonlyMap<string, { meta?: ExtensionMeta }>
}): void {
  if (!dependencies || Array.isArray(dependencies)) return

  for (const [dependencyName, dependency] of Object.entries(dependencies)) {
    const target = plugins.get(dependencyName)

    if (!target) {
      if (dependency?.optional) continue

      throw new Diagnostics.Error({
        code: Diagnostics.code.missingDependency,
        severity: 'error',
        message: `Plugin "${dependencyName}" is required by "${name}" but not found.`,
        help: `Add "${dependencyName}" to the \`plugins\` array in kubb.config.ts.`,
        location: { kind: 'config' },
        plugin: name,
      })
    }

    const range = dependency?.version
    const version = target.meta?.version
    if (!range || !version || satisfies(version, range, { includePrerelease: true })) continue

    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleDependency,
      severity: 'error',
      message: `"${name}" requires "${dependencyName}" ${range}, but ${version} is configured.`,
      help: `Install a version of "${dependencyName}" that satisfies ${range}.`,
      location: { kind: 'config' },
      plugin: name,
    })
  }
}

/**
 * The function an extension definition returns. Call it with user options to get the extension.
 */
export type ExtensionFactory<TKind extends ExtensionKind, TOptions, TExtension, TName extends string = string> = {
  (options?: TOptions): TExtension
  kind: TKind
  meta: ExtensionMeta<TName>
}

/**
 * Builds the factory behind `defineExtension`. It passes `{}` when called without options, and carries `kind` and
 * `meta` so tools can read them without calling it.
 *
 * @internal
 */
export function createExtensionFactory<TKind extends ExtensionKind, TOptions extends object, TExtension, TName extends string>({
  kind,
  meta,
  build,
}: {
  kind: TKind
  meta: ExtensionMeta<TName>
  build: (options: TOptions) => TExtension
}): ExtensionFactory<TKind, TOptions, TExtension, TName> {
  return Object.assign((options: TOptions = {} as TOptions) => build(options), { kind, meta })
}

/**
 * The context of the `setup` of an adapter: its `this`, its `kubb` argument, and what the
 * `setOptions()` and `useOptions()` composables read.
 */
export type ExtensionSetupContext<TOptions extends object = object, TResolvedOptions extends object = TOptions> = {
  /**
   * The options the user passed to the factory.
   */
  options: TOptions
  /**
   * Sets the resolved options, merged onto the user's options.
   */
  setOptions(options: TResolvedOptions): void
}

/**
 * The `setup` of an adapter. `setOptions` sets the resolved options. Returning them is deprecated and
 * stops working in Kubb v6.
 */
export type ExtensionSetup<TOptions extends object = object, TResolvedOptions extends object = TOptions> = (
  this: ExtensionSetupContext<TOptions, TResolvedOptions>,
  options: TOptions,
  kubb: ExtensionSetupContext<TOptions, TResolvedOptions>,
) => TResolvedOptions | void

/**
 * Runs the `setup` of an adapter, and returns the user's options with what `setOptions` set merged onto them,
 * or the options `setup` returned.
 *
 * @internal
 */
export function resolveOptions<TOptions extends object, TResolvedOptions extends object>({
  options,
  setup,
}: {
  options: TOptions
  setup: ExtensionSetup<TOptions, TResolvedOptions> | undefined
}): TOptions | TResolvedOptions {
  if (!setup) return options

  const resolved: { options: TOptions | TResolvedOptions } = { options }
  const ctx: ExtensionSetupContext<TOptions, TResolvedOptions> = {
    options,
    setOptions(next) {
      resolved.options = { ...resolved.options, ...next }
    },
  }
  // Returning the resolved options from `setup` is deprecated. Removed in Kubb v6.
  const returned = withContext(ctx, () => setup.call(ctx, options, ctx))

  return returned ?? resolved.options
}

/**
 * Builds the factory for a deprecated parser. The parser keeps the user's options, so `parsers` reads its `extension`,
 * and `parse` runs with the options its `setup` resolved, so `parserTs().parse(file)` still prints in tests.
 */
function createParserFactory<TOptions extends object, TResolvedOptions extends object>(
  definition: ParserDefinition<TOptions, TResolvedOptions>,
): ParserFactory<TOptions> {
  const { meta, setup, match, parse, print, copy } = definition
  const create = (options: TOptions = {} as TOptions) => {
    const resolved = resolveOptions({ options, setup }) as TResolvedOptions

    return { name: meta.name, kind: 'parser' as const, meta, options, match, print, copy, parse: (file: FileNode) => parse(file, { options: resolved }) }
  }

  return Object.assign(create, { kind: 'parser' as const, meta })
}

/**
 * Defines a plugin and returns a factory that takes the user's options. Name plugins `plugin-<feature>`.
 *
 * @example
 * ```ts
 * defineExtension<PluginZod>({
 *   kind: 'plugin',
 *   meta: { name: 'plugin-zod' },
 *   setup({ output = { path: 'zod' } }) {
 *     this.setOptions({ output })
 *   },
 * })
 * ```
 */
export function defineExtension<TFactory extends PluginType = PluginType>(definition: { kind: 'plugin' } & PluginDefinition<TFactory>): PluginFactory<TFactory>
/**
 * @deprecated Define `match` and `parse` through `defineExtension` from `kubb/kit` instead of `build`. Removed in Kubb v6.
 */
export function defineExtension<T extends AdapterType = AdapterType>(definition: { kind: 'adapter' } & AdapterDefinition<T>): AdapterFactory<T>
/**
 * @deprecated Kubb prints TypeScript and TSX itself. A parser only passes its `extension` option to
 * `output.extension` when a config lists it in `parsers`. Removed in Kubb v6.
 */
export function defineExtension<TOptions extends object = object, TResolvedOptions extends object = TOptions>(
  definition: { kind: 'parser' } & (ParserDefinition<TOptions, TResolvedOptions> | ParserBuildDefinition<TOptions>),
): ParserFactory<TOptions>
export function defineExtension(
  definition:
    | ({ kind: 'plugin' } & PluginDefinition)
    | ({ kind: 'adapter' } & AdapterDefinition)
    | ({ kind: 'parser' } & (ParserDefinition | ParserBuildDefinition)),
) {
  switch (definition.kind) {
    case 'plugin': {
      const { meta, dependencies, enforce, hooks = {}, setup } = definition
      // Keeps the raw options: Studio and config merging read them back.
      return createExtensionFactory({
        kind: 'plugin',
        meta,
        build: (options: object): Plugin => ({ name: meta.name, meta, options, dependencies, enforce, hooks, setup }),
      })
    }
    case 'adapter':
      return createAdapter(definition)
    case 'parser':
      return 'build' in definition ? defineParser(definition) : createParserFactory(definition)
  }
}
