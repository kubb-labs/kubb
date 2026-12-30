import type { PossiblePromise } from '@internals/utils'
import type { FileNode, InputMeta } from '@kubb/ast'
import type { Adapter } from './adapter.ts'
import type { CoreDiagnosticCodes } from './diagnosticCatalog.ts'
import type { RunEventNames } from './kubbEvents.ts'
import type { ProblemCode } from './diagnostics.ts'
import type { ImportExtension } from './typescript/index.ts'
import type { ExtractRegistryKey, Plugin } from './plugin.ts'

/**
 * Source to generate from. Kubb detects what it was given:
 *
 * - A string that is a local file path (absolute or relative to the config file) or a URL is
 *   read and parsed by the adapter (e.g. an OpenAPI YAML or JSON spec).
 * - A string that is inline OpenAPI content (JSON or YAML) is parsed directly.
 * - A parsed object is used as-is, without touching the filesystem.
 *
 * @example
 * ```ts
 * './petstore.yaml'                       // local path
 * 'https://example.com/openapi.json'      // URL
 * '{ "openapi": "3.1.0", "info": {...} }' // inline JSON
 * { openapi: '3.1.0', info: { ... } }     // parsed object
 * ```
 */
export type Input = string | Record<string, unknown>

/**
 * A post-generate step: a shell command string, or an object that pairs the command with a `name`
 * shown in the CLI output. Steps run in sequence after the generated files are formatted and linted.
 */
export type PostGenerateCommand = string | { name?: string; command: string }

/**
 * Resolved build configuration for a Kubb run: what to generate from (adapter, input), where to
 * write it (output), and how (plugins). See
 * `UserConfig` for the relaxed form with defaults applied.
 *
 * @private
 */
export type Config<TInput = Input> = {
  /**
   * Display name for this configuration in CLI output and logs.
   * Useful when running multiple builds with `defineConfig` arrays.
   *
   * @example
   * ```ts
   * name: 'api-client'
   * ```
   */
  name?: string
  /**
   * Project root directory, absolute or relative to the config file. Already
   * resolved on the `Config` instance (see `UserConfig` for the optional
   * form and its default).
   */
  root: string
  /**
   * Adapter that parses input files into the universal AST representation.
   * Use `@kubb/adapter-oas` for OpenAPI/Swagger or `@kubb/adapter-asyncapi` for other formats.
   *
   * When omitted, Kubb runs in plugin-only mode: each plugin's `setup` runs and the `files` it
   * returns are written, but no AST walk occurs and no plugin's visitor runs.
   *
   * @example
   * ```ts
   * import { adapterOas } from '@kubb/adapter-oas'
   * export default defineConfig({
   *   adapter: adapterOas(),
   *   input: './petstore.yaml',
   * })
   * ```
   */
  adapter?: Adapter
  /**
   * Source to generate code from: a local file path, a URL, inline OpenAPI content
   * (JSON or YAML string), or a parsed spec object. Kubb detects which one it was given.
   * Required when an adapter is configured. Omit it when running in plugin-only mode.
   */
  input?: TInput
  output: {
    /**
     * Output directory for generated files, absolute or relative to `root`. Plugins can nest
     * subdirectories under it by grouping strategy (tag, path).
     *
     * @example
     * ```ts
     * output: {
     *   path: './src/gen',  // generates ./src/gen/api.ts, ./src/gen/types.ts, etc.
     * }
     * ```
     */
    path: string
    /**
     * Remove every file in the output directory before the build, so stale output isn't mixed
     * with new files. Leave `false` to preserve manual edits in the output directory.
     *
     * clean only removes generated code. When `path` resolves to the project root or an ancestor
     * of it, the build throws instead of wiping `kubb.config` and your source files.
     *
     * @example
     * ```ts
     * clean: true  // wipes ./src/gen/* before generating
     * ```
     */
    clean?: boolean
    /**
     * Set to `false` to generate without writing to the project. The build then returns each file with
     * its printed `text`, and skips `clean`, `format`, `lint`, `postGenerate`, and `kubb-lock.json`.
     * Use it for a dry run, a test, or a host that places the files itself.
     *
     * @default true
     * @example
     * ```ts
     * const { files } = await createKubb({ input, output: { path: './src/gen', write: false } }).generate()
     * const text = files.find((file) => file.baseName === 'pet.ts')?.text
     * ```
     */
    write?: boolean
    /**
     * Format the generated files after generation. `'auto'` runs the first formatter it finds
     * (oxfmt, biome, or prettier), a named tool forces that one, and `false` skips formatting.
     * `'bun'` runs `bun fmt` and needs Bun 1.4.4 or later.
     *
     * @example
     * ```ts
     * format: 'auto'        // auto-detect oxfmt, biome, or prettier
     * format: 'prettier'    // force prettier
     * format: 'bun'         // force `bun fmt`
     * format: false         // skip formatting
     * ```
     */
    format?: 'auto' | 'prettier' | 'biome' | 'oxfmt' | 'bun' | false
    /**
     * Lint the generated files after generation. `'auto'` runs the first linter it finds
     * (oxlint, biome, or eslint), a named tool forces that one, and `false` skips linting.
     * `'bun'` runs `bun lint` and needs Bun 1.5 or later.
     *
     * @example
     * ```ts
     * lint: 'auto'      // auto-detect oxlint, biome, or eslint
     * lint: 'eslint'    // force eslint
     * lint: 'bun'       // force `bun lint`
     * lint: false       // skip linting
     * ```
     */
    lint?: 'auto' | 'eslint' | 'biome' | 'oxlint' | 'bun' | false
    /**
     * Shell commands to run after the generated files are formatted and linted, for post-processing
     * such as a type check or a custom script. Steps run in sequence from the `root` directory. Pass
     * a plain command string, or `{ name, command }` to label the step in the CLI output.
     *
     * @example
     * ```ts
     * postGenerate: ['npm run typecheck']
     * postGenerate: [{ name: 'types', command: 'npm run typecheck' }, 'biome check --write ./src/gen']
     * ```
     */
    postGenerate?: Array<PostGenerateCommand>
    /**
     * Banner prepended to every generated file. `'simple'` is the basic Kubb notice, `'full'` adds
     * source, title, and OpenAPI spec version, and `false` omits it.
     *
     * @default 'simple'
     * @example
     * ```ts
     * defaultBanner: 'simple'   // "Generated by Kubb (https://kubb.dev/). Do not edit manually."
     * defaultBanner: 'full'     // adds source, title, and OpenAPI spec version
     * defaultBanner: false      // no banner
     * ```
     */
    defaultBanner?: 'simple' | 'full' | false
    /**
     * Extension written on relative `import` and `export` specifiers. Each key is the extension of a generated file, and its
     * value is the extension its relative specifiers get. `''` drops it, and so does a file whose extension has no key.
     * Package specifiers and file names on disk never change. Also applies to the templates a plugin copies into the output.
     *
     * Use `{ '.ts': '.js' }` for ESM output compiled to JavaScript, or `{ '.ts': '.ts' }` to run the `.ts` files directly in
     * Node.js or compile them with `rewriteRelativeImportExtensions`. Add a `.tsx` key for `.tsx` files.
     *
     * @default { '.ts': '' }
     * @example
     * ```ts
     * extension: { '.ts': '.js' }                  // import './api.js' instead of './api'
     * extension: { '.ts': '.js', '.tsx': '.js' }   // the same for .tsx files
     * ```
     */
    extension?: ImportExtension
  } & ExtractRegistryKey<Kubb.ConfigOptionsRegistry, 'output'>
  /**
   * Schemas that several configs of a `defineConfig([...])` array define identically, written once to a shared directory.
   * Give every config that shares the directory the same `path`.
   *
   * @example
   * ```ts
   * shared: { path: './src/gen/shared' }
   * ```
   */
  shared?: {
    /**
     * Directory the shared schemas are written to, with the plugin layout, resolved against `root`.
     */
    path: string
  }
  /**
   * Plugins that run during the build to generate code and transform the AST. Each one processes
   * the adapter's AST and can emit files for a different target (TypeScript, Zod, Faker). A plugin
   * that depends on another throws when that plugin isn't registered.
   *
   * @example
   * ```ts
   * import { pluginTs } from '@kubb/plugin-ts'
   * import { pluginZod } from '@kubb/plugin-zod'
   *
   * plugins: [
   *   pluginTs({ output: { path: './src/gen' } }),
   *   pluginZod({ output: { path: './src/gen' } }),
   * ]
   * ```
   */
  plugins: Array<Plugin>
  /**
   * Controls which diagnostics the build reports.
   */
  diagnostics?: {
    /**
     * Warning and info codes to drop from the CLI output, reports, and the `diagnostics` of a run's result.
     * Errors are never dropped, so a failing build still fails.
     *
     * @example
     * ```ts
     * diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] }
     * ```
     */
    ignore?: Array<ProblemCode>
  }
}

/**
 * Partial `Config` for user-facing entry points with sensible defaults.
 *
 * `UserConfig` is what you pass to `defineConfig()`. It has optional `root`, `plugins`, and `adapter`
 * fields (which fall back to sensible defaults). All other Config options are available, including `output`, `input`,
 * and `hooks`.
 *
 * @example
 * ```ts
 * export default defineConfig({
 *   input: './petstore.yaml',
 *   output: { path: './src/gen' },
 *   plugins: [pluginTs(), pluginZod()],
 * })
 * ```
 */
export type UserConfig<TInput = Input> = Omit<Config<TInput>, 'root' | 'plugins' | 'adapter'> & {
  /**
   * Project root directory, absolute or relative to the config file location.
   * When loaded from a config file, it defaults to that file's folder, or the folder above
   * `.config/` or `configs/`. `createKubb` without a config file uses `process.cwd()`.
   */
  root?: string
  /**
   * Adapter that parses your API specification into Kubb's universal AST.
   * When omitted, Kubb runs in plugin-only mode.
   */
  adapter?: Adapter
  /**
   * Plugins that execute during the build to generate code and transform the AST.
   * @default []
   */
  plugins?: Array<Plugin>
}

declare global {
  namespace Kubb {
    /**
     * Registry that maps plugin names to their `PluginType`.
     * Augment this interface in each plugin's `types.ts` to enable automatic
     * typing for `getPlugin` and `requirePlugin`.
     *
     * @example
     * ```ts
     * // packages/plugin-ts/src/types.ts
     * declare global {
     *   namespace Kubb {
     *     interface PluginRegistry {
     *       'plugin-ts': PluginTs
     *     }
     *   }
     * }
     * ```
     */
    interface PluginRegistry {}

    /**
     * Extension point for root `Config['output']` options.
     * Augment the `output` key in plugin packages to add extra fields
     * to the global output configuration without touching core types.
     *
     * @example
     * ```ts
     * // packages/plugin-barrel/src/types.ts
     * declare global {
     *   namespace Kubb {
     *     interface ConfigOptionsRegistry {
     *       output: {
     *         barrel?: BarrelConfig | false
     *       }
     *     }
     *   }
     * }
     * ```
     */
    interface ConfigOptionsRegistry {}

    /**
     * Extension point for per-plugin `Output` options.
     * Augment the `output` key in plugin packages to add extra fields
     * to the per-plugin output configuration without touching core types.
     *
     * @example
     * ```ts
     * // packages/plugin-barrel/src/types.ts
     * declare global {
     *   namespace Kubb {
     *     interface PluginOptionsRegistry {
     *       output: {
     *         barrel?: PluginBarrelConfig | false
     *       }
     *     }
     *   }
     * }
     * ```
     */
    interface PluginOptionsRegistry {}

    /**
     * Registry of memo key prefixes to the value stored under them, so `memo(`prefix:rest`, compute)`
     * returns that type. Augment it the way `PluginRegistry` is augmented.
     */
    interface MemoRegistry {
      name: string
      resolveName: string
      /**
       * The absolute `shared.path` and the shared schemas this build defines, set by the driver before setup.
       */
      'kubb:sharedSchemas': { path: string; schemas: Array<string>; written: Map<string, string> } | undefined
    }

    /**
     * Registry of the names in `Diagnostics.code` and their codes, which a `Diagnostics.Error` accepts. Another package
     * augments it with its own codes, and passes their texts to `Diagnostics.register`.
     *
     * @example
     * ```ts
     * // packages/studio/src/studioDiagnostics.ts
     * declare global {
     *   namespace Kubb {
     *     interface DiagnosticRegistry {
     *       studioRefused: 'KUBB_STUDIO_REFUSED'
     *     }
     *   }
     * }
     * ```
     */
    interface DiagnosticRegistry extends CoreDiagnosticCodes {}

    /**
     * Registry of the names in `eventName`. Another package augments it with the events it sends, and passes them to
     * `registerEventNames`.
     *
     * @example
     * ```ts
     * // packages/studio/src/runnerEvents.ts
     * declare global {
     *   namespace Kubb {
     *     interface EventNameRegistry {
     *       studioConnected: 'studio:connected'
     *     }
     *   }
     * }
     * ```
     */
    interface EventNameRegistry extends RunEventNames {}

    /**
     * Registry of hook names to their listener argument tuples.
     * A host augments this interface to add its own hook events without touching core types.
     *
     * @example
     * ```ts
     * // packages/my-host/src/hooks.ts
     * declare global {
     *   namespace Kubb {
     *     interface KubbHooksRegistry {
     *       'my-host:connected': [ctx: { url: string }]
     *     }
     *   }
     * }
     * ```
     */
    interface KubbHooksRegistry {
      'kubb:plugins:start': [ctx: KubbPluginsStartContext]
      'kubb:plugins:end': [ctx: KubbPluginsEndContext]
      'kubb:file:processed': [ctx: KubbFileProcessedContext]
    }
  }
}

/**
 * The hooks of a build. Core calls one and waits for its listeners, so a host can act before the build goes on. To
 * follow a build, read `events` of `Kubb.generate(configs)` while you loop over its results, which is what runs the
 * build. A plugin does not listen. It adds files with `finalize`.
 *
 * A host adds its own hook names to this type by augmenting {@link Kubb.KubbHooksRegistry}.
 *
 * @example
 * ```ts
 * kubb.hooks.hook('kubb:plugins:start', ({ meta }) => {
 *   console.log(`Generating ${meta?.title ?? 'the spec'}`)
 * })
 * ```
 */
export type KubbHooks = Kubb.KubbHooksRegistry

/** What every file-carrying hook context shares: the files of the build so far. */
export type FilesContext = {
  /** Snapshot of all files accumulated so far, including those added by plugins that already ran. */
  readonly files: ReadonlyArray<FileNode>
}

export type KubbPluginsStartContext = FilesContext & {
  /**
   * Resolved configuration for this build.
   */
  config: Config
  /**
   * Adapter that parsed the input into the universal AST.
   */
  adapter: Adapter
  /**
   * Metadata about the parsed document (title, version, base URL, circular schema names, enum names).
   * To observe individual schemas and operations, use a plugin's visitor.
   */
  meta: InputMeta | undefined
  /**
   * How many schemas and operations the parsed document holds, the totals for a progress display.
   */
  nodeCounts: { schemas: number; operations: number }
}

export type KubbPluginsEndContext = FilesContext & {
  /**
   * Resolved configuration for this build.
   */
  config: Config
}

export type KubbFileProcessedContext = {
  /** The file that was just printed. */
  file: FileNode
  /** The printed content, before the write trims it or an output pass such as a formatter rewrites it. */
  source: string
  /** What `file.path` held before the write. `null` when the path was missing, `output.clean` emptied its folder, or `output.write` is `false`. */
  stored?: string | null
}

/**
 * CLI options derived from command-line flags.
 */
export type CLIOptions = {
  /**
   * Path to the Kubb config file.
   */
  config?: string
  /**
   * OpenAPI input path or URL passed as the positional argument to `kubb generate`.
   * Overrides `config.input` when set.
   */
  input?: string
  /**
   * Re-run generation whenever input files change.
   */
  watch?: boolean
  /**
   * Controls how much output the CLI prints.
   *
   * @default 'info'
   */
  logLevel?: 'silent' | 'info' | 'verbose'
}

/**
 * All accepted forms of a Kubb configuration.
 * Accepts `Config`/`Config[]`/promise or a factory (optionally receiving `TCliOptions`).
 */
export type PossibleConfig<TCliOptions = undefined> =
  | PossiblePromise<Config | Array<Config>>
  | ((...args: [TCliOptions] extends [undefined] ? [] : [TCliOptions]) => PossiblePromise<Config | Array<Config>>)

/**
 * A file a build generated. `text` is the source Kubb printed for it, set only when `output.write`
 * is `false`: a written file is read from `path`, where a formatter may have rewritten it.
 *
 * @example
 * ```ts
 * const { files } = await createKubb({ ...config, output: { ...config.output, write: false } }).generate()
 * for (const { path, text } of files) console.log(path, text?.length)
 * ```
 */
export type GeneratedFile = FileNode & {
  text?: string
}
