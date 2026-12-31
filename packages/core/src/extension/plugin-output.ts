import path from 'node:path'
import type { InputMeta } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'

/**
 * Document metadata extended with per-file context, passed to a `banner`/`footer` function.
 *
 * @example Skip a directive on barrels
 * `banner: (meta) => meta.isBarrel ? '' : "'use server'"`
 */
export type BannerMeta = InputMeta & {
  /**
   * Full output path of the file being generated.
   */
  filePath: string
  /**
   * File name only, e.g. `'stocks.ts'`.
   */
  baseName: string
  /**
   * `true` for `index.ts` re-export barrels.
   */
  isBarrel: boolean
}

/**
 * Barrel export strategy.
 *
 * - `'all'` generates `export * from '...'` for every file
 * - `'named'` generates `export { name1, name2 } from '...'` using each file's named exports
 */
export type BarrelType = 'all' | 'named'

/**
 * Barrel configuration at the plugin level.
 * Supports nested barrel generation in subdirectories.
 *
 * @example
 * ```ts
 * barrel: { type: 'named' }  // single barrel with named exports
 * barrel: { type: 'all', nested: true }  // hierarchical barrels with wildcard exports
 * barrel: { type: 'named', nested: true }  // hierarchical barrels with named exports
 * barrel: { type: 'named', namespace: true }  // also export subdirectories as named namespaces
 * barrel: false  // no barrel generated (default)
 * ```
 */
export type PluginBarrelConfig = {
  /**
   * Export strategy for the plugin's barrel files.
   * - `'all'` wildcard exports: `export * from './file'`
   * - `'named'` explicit exports: `export { x, y } from './file'`
   */
  type: BarrelType
  /**
   * Generate an `index.ts` in every sub-directory, each re-exporting only what's directly inside it.
   * Creates a hierarchical barrel structure instead of flat exports from the root.
   */
  nested?: boolean | undefined
  /**
   * Add a named namespace export for each immediate subdirectory, alongside its standalone exports.
   * Enables nested barrels. Names use the PascalCase directory name, prefixed with `_`
   * when empty or starting with a digit. Use `group.name` to name services such as `PetService`.
   * Needs its own `output.path`: a plugin writing to the output root gets a warning and no namespaces.
   *
   * @example
   * ```ts
   * barrel: { type: 'named', namespace: true }
   * // export * as PetService from './petService/index.ts'
   * ```
   */
  namespace?: boolean | undefined
}

/**
 * Barrel configuration at the root config level: the export strategy only, since the root barrel is never nested.
 */
export type BarrelConfig = Pick<PluginBarrelConfig, 'type'>

/**
 * How a plugin consolidates its generated code into files.
 * - `'file'` writes everything into a single file.
 * - `'directory'` writes one file per operation or schema under `path`.
 */
export type OutputMode = 'directory' | 'file'

/**
 * Output configuration shared by every plugin.
 *
 * @example One file per schema or operation
 * ```ts
 * const output: Output = { path: 'types', banner: '// Generated, do not edit.' }
 * ```
 *
 * @example A single file
 * ```ts
 * const output: Output = { path: 'types.ts' }
 * ```
 */
export type Output = {
  /**
   * Directory where the plugin writes its generated code, resolved against the global
   * `output.path` set on `defineConfig`. With `mode: 'file'`, this is the full output file
   * path and must include the extension (e.g. `'types.ts'`, `'models.py'`).
   */
  path: string
  /**
   * How generated code is consolidated into files.
   * - `'file'` writes everything into a single file. The `path` must include the file extension.
   * - `'directory'` writes one file per operation or schema under `path`.
   *
   * Defaults to `'file'` when `path` carries an extension and `'directory'` when it does not.
   */
  mode?: OutputMode | undefined
  /**
   * Text prepended to every generated file. Useful for license headers,
   * lint disables, or `@ts-nocheck` directives.
   *
   * A string is applied to every file (including barrels).
   * Pass a function to compute the banner from the file's `BannerMeta` document metadata
   * plus per-file context (`isBarrel`, `filePath`, `baseName`), so you can
   * skip the banner on specific files.
   *
   * @example Add a directive to source files but not to barrels
   * `banner: (meta) => meta.isBarrel ? '' : "'use server'"`
   */
  banner?: string | ((meta: BannerMeta) => string) | undefined
  /**
   * Text appended at the end of every generated file. Mirror of `banner`.
   * Pass a function to compute the footer from the file's `BannerMeta`.
   */
  footer?: string | ((meta: BannerMeta) => string) | undefined
  /**
   * Barrel configuration for this plugin's output.
   * Set to `{ type: 'named' | 'all' }` to opt this plugin into a barrel. Set to `false`
   * (the default) to disable barrel generation for this plugin entirely, which also
   * excludes the plugin's files from the root barrel.
   *
   * Falls back to `config.output.barrel` when omitted.
   *
   * @default false
   */
  barrel?: PluginBarrelConfig | false | undefined
}

/**
 * Groups generated files into subdirectories based on an OpenAPI tag or path
 * segment.
 *
 * @example
 * ```ts
 * const group: Group = { type: 'tag', name: ({ group }) => `${group}Controller` }
 * ```
 */
export type Group = {
  /**
   * Property used to assign each operation to a group.
   * - `'tag'` uses the first tag (`operation.getTags().at(0)?.name`), nested in the folders of its `parent` tags.
   * - `'path'` uses the first segment of the operation's URL.
   */
  type: 'tag' | 'path'
  /**
   * Returns the subdirectory name for `group`: the tag for `tag` groups, or the full URL path, such as
   * `/pet/{petId}`, for `path` groups. Defaults to the camelCased tag, or the camelCased first path segment.
   */
  name?: ((context: { group: string }) => string) | undefined
}

/**
 * Couples `output.mode` with the plugin's `group` option at the type level.
 * - An explicit `mode: 'file'` forbids `group` (a single file has nothing to group).
 * - Omitting `mode`, or setting it to `'directory'`, allows an optional `group`.
 *
 * `mode` is normally inferred from `output.path` (an extension means `'file'`, anything
 * else `'directory'`), so `group` rarely needs `mode` spelled out alongside it. Set
 * `mode: 'directory'` explicitly only to override that inference, such as a directory
 * name that carries a dot (`path: 'clients.v2'`).
 *
 * Intersect into a plugin's `Options` type instead of declaring `output` and
 * `group` directly, since `mode` lives inside `output` while `group` is its sibling.
 * The generic keeps a plugin's extended `Output` shape intact.
 *
 * @example
 * ```ts
 * export type Options = OutputOptions & {
 *   exclude?: Array<Filter>
 * }
 * ```
 */
export type OutputOptions<TOutput extends Output = Output> =
  | {
      output?: (TOutput & { mode?: 'directory' | undefined }) | undefined
      group?: Group | undefined
    }
  | {
      output?: (TOutput & { mode: 'file' }) | undefined
      group?: never
    }

/**
 * Merges the `output.mode` default into the output config and validates the combination.
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when `mode: 'file'` is paired with a `group` option,
 * since a single-file output has nothing to group.
 *
 * An omitted `mode` follows the shape of `path`: an extension means a single file, anything
 * else is a directory. Plugin defaults such as `path: 'types'` name a directory, so they
 * generate without the caller spelling out `mode`.
 */
export function normalizeOutput({ output, group, pluginName }: { output: Output; group?: Group | undefined; pluginName: string }): Output {
  const mode = output.mode ?? (path.extname(output.path) ? 'file' : 'directory')

  if (mode === 'file' && group) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `Plugin "${pluginName}" resolves \`output.mode\` to 'file' but also configures a \`group\` option.`,
      help: "A single-file output has nothing to group. Remove the `group` option, give `output.path` an extensionless directory name, or set `output.mode: 'directory'` explicitly.",
      location: { kind: 'config' },
      plugin: pluginName,
    })
  }

  return { ...output, mode }
}
