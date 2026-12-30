import type { PossiblePromise } from '@internals/utils'
import type { FileNode, InputMeta, InputNode } from '@kubb/ast'
import type { Adapter } from './adapter.ts'
import type { DeprecatedParsers } from './deprecated.ts'
import type { Storage } from './storage.ts'
import type { Diagnostic, ProblemCode, ProblemDiagnostic, UpdateDiagnostic } from './diagnostics.ts'
import type { ImportExtension } from './typescript/index.ts'
import type { Security } from './harness/types.ts'
import type {
  ExtractRegistryKey,
  KubbPluginEndContext,
  KubbPluginSetupContext,
  KubbPluginStartContext,
  Plugin,
  PluginName,
  ResolvePluginOptions,
} from './plugin.ts'
import type { Driver } from './driver.ts'
import type { CommandResult } from './output/runCommand.ts'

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
 * write it (output), how (plugins), and the runtime pieces (storage). See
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
   * When omitted, Kubb runs in plugin-only mode: `kubb:plugin:setup` fires and files
   * injected via `injectFile` are written, but no AST walk occurs and plugin visit hooks
   * never run.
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
     * Use it for a dry run, a test, or a host that places the files itself. It wins over `storage`.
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
   * Where generated files are persisted. Defaults to `fsStorage()` (disk). Pass `memoryStorage()`
   * to keep files in RAM, or implement `Storage` for a custom backend such as cloud or a database.
   *
   * @default fsStorage()
   * @example
   * ```ts
   * import { memoryStorage } from '@kubb/core'
   *
   * // Keep generated files in memory (useful for testing, CI pipelines)
   * storage: memoryStorage()
   *
   * // Use custom S3 storage
   * storage: myS3Storage()
   * ```
   *
   * @see {@link Storage} interface for implementing custom backends.
   * @deprecated Set `output.write: false` to keep the output in memory, and place the returned files yourself for another backend. Removed in Kubb v6.
   */
  storage: Storage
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
   * Parsers from `@kubb/parser-ts`. Kubb reads only their `extension` option, which `output.extension` overrides.
   *
   * @deprecated Kubb prints TypeScript and TSX itself. Remove `parsers` and move `extension` to `output.extension`.
   * Removed in Kubb v6.
   */
  parsers?: DeprecatedParsers
  /**
   * Which local files and hosts the spec may make Kubb read. A `$ref` to a target the rules refuse
   * fails with `KUBB_ACCESS_REFUSED`. Unset, `kubb generate` reads every file and host.
   *
   * @example
   * ```ts
   * security: {
   *   read: { allow: ['../shared-schemas'] },
   *   net: { allow: ['specs.corp.internal'] },
   * }
   * ```
   */
  security?: Security
  /**
   * Controls which diagnostics the build reports.
   */
  diagnostics?: {
    /**
     * Warning and info codes to drop from the CLI output, reports, and `safeBuild().diagnostics`.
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
 * `storage`, and `hooks`.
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
export type UserConfig<TInput = Input> = Omit<Config<TInput>, 'root' | 'plugins' | 'adapter' | 'storage'> & {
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
  /**
   * Storage backend that controls where and how generated files are persisted.
   * @default fsStorage()
   * @deprecated Set `output.write: false` to keep the output in memory, and place the returned files yourself for another backend. Removed in Kubb v6.
   */
  storage?: Storage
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
     * // packages/plugin-barrel/src/plugin.ts
     * declare global {
     *   namespace Kubb {
     *     interface ConfigOptionsRegistry {
     *       output: {
     *         barrel?: import('./types.ts').BarrelConfig | false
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
     * // packages/plugin-barrel/src/plugin.ts
     * declare global {
     *   namespace Kubb {
     *     interface PluginOptionsRegistry {
     *       output: {
     *         barrel?: import('./types.ts').PluginBarrelConfig | false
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
     * Registry of hook names to their listener argument tuples.
     * Augment this interface to add hook events without touching core types.
     *
     * @example
     * ```ts
     * // packages/my-plugin/src/hooks.ts
     * declare global {
     *   namespace Kubb {
     *     interface KubbHooksRegistry {
     *       'my-plugin:ready': [ctx: { count: number }]
     *     }
     *   }
     * }
     * ```
     */
    interface KubbHooksRegistry {
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:lifecycle:start': [ctx: KubbLifecycleStartContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:lifecycle:end': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:generation:start': [ctx: KubbGenerationStartContext]
      /** @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6. */
      'kubb:generation:end': [ctx: KubbGenerationEndContext]
      /** @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6. */
      'kubb:generation:summary': [ctx: KubbGenerationSummaryContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:setup:start': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:setup:end': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:format:start': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:format:end': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:lint:start': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:lint:end': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:commands:start': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:commands:end': []
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:command:start': [ctx: KubbCommandStartContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:command:line': [ctx: KubbCommandLineContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:command:end': [ctx: KubbCommandEndContext]
      /** @deprecated Kubb v6 sends the event `kubb:message` with a `level`. Removed in Kubb v6. */
      'kubb:info': [ctx: KubbMessageContext]
      /** @deprecated Kubb v6 sends the event `kubb:diagnostic`, with the code `KUBB_UNKNOWN` for an error without one. Removed in Kubb v6. */
      'kubb:error': [ctx: KubbErrorContext]
      /** @deprecated Kubb v6 sends the event `kubb:action:done` with `status: 'success'`. Removed in Kubb v6. */
      'kubb:success': [ctx: KubbMessageContext]
      /** @deprecated Kubb v6 sends the event `kubb:message` with a `level`. Removed in Kubb v6. */
      'kubb:warn': [ctx: KubbMessageContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:diagnostic': [ctx: KubbDiagnosticContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:files:processing:start': [ctx: KubbFilesProcessingStartContext]
      /** @deprecated Use `kubb:file:processed`. Removed in Kubb v6. */
      'kubb:files:processing:update': [ctx: KubbFilesProcessingUpdateContext]
      'kubb:file:processed': [ctx: KubbFileProcessedContext]
      /** @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6. */
      'kubb:files:processing:end': [ctx: KubbFilesProcessingEndContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:plugin:start': [ctx: KubbPluginStartContext]
      /** @deprecated Kubb v6 sends this as an event of the run. Removed in Kubb v6. */
      'kubb:plugin:end': [ctx: KubbPluginEndContext]
      /** @deprecated Use the plugin's `setup`. Removed in Kubb v6. */
      'kubb:plugin:setup': [ctx: KubbPluginSetupContext]
      'kubb:plugins:start': [ctx: KubbPluginsStartContext]
      'kubb:plugins:done': [ctx: KubbPluginsDoneContext]
      /** @deprecated Use `kubb:plugins:start`. Removed in Kubb v6. */
      'kubb:build:start': [ctx: KubbBuildStartContext]
      /** @deprecated Use `kubb:plugins:done`, or `finalize` to add files from a plugin. Removed in Kubb v6. */
      'kubb:plugins:end': [ctx: KubbPluginsEndContext]
      /** @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6. */
      'kubb:build:end': [ctx: KubbBuildEndContext]
    }
  }
}

/**
 * Lifecycle hooks emitted during Kubb code generation.
 * Attach listeners before calling `setup()` or `build()` to observe and react to build progress.
 *
 * A package can add its own hook names to this type by augmenting
 * {@link Kubb.KubbHooksRegistry} instead of exporting a second, separate hook type. Studio's
 * connection and RPC hooks intentionally use its separate `StudioHooks` registry.
 *
 * @example
 * ```ts
 * kubb.hooks.hook('kubb:plugins:done', ({ files }) => {
 *   console.log(`Writing ${files.length} files`)
 * })
 * ```
 */
export type KubbHooks = Kubb.KubbHooksRegistry

/**
 * The file access every file-carrying hook context shares: a lazy snapshot of the files so far, and a way to add more.
 *
 * @deprecated Read `files` of `kubb:plugins:done`, and return files from a plugin's `finalize`. Removed in Kubb v6.
 */
export type FilesContext = {
  /** Snapshot of all files accumulated so far, including those added by plugins that already ran. */
  readonly files: ReadonlyArray<FileNode>
  /**
   * Adds or merges one or more files into the file manager.
   *
   * @deprecated Return the files from a plugin's `finalize`. Removed in Kubb v6.
   */
  upsertFile: (...files: Array<FileNode>) => void
}

/**
 * What a `kubb:plugins:start` listener gets when the spec is parsed, before the plugins run.
 */
export type KubbPluginsStartContext = {
  /**
   * Resolved configuration for this build.
   */
  config: Config
  /**
   * Adapter that parsed the input into the universal AST.
   */
  adapter: Adapter
}

/**
 * What a `kubb:plugins:done` listener gets after every plugin, before Kubb writes the files.
 */
export type KubbPluginsDoneContext = {
  /**
   * Resolved configuration for this build.
   */
  config: Config
  /**
   * Every file of the build, with those the plugins added in `finalize`.
   */
  readonly files: ReadonlyArray<FileNode>
}

/**
 * @deprecated Use `KubbPluginsStartContext` of `kubb:plugins:start`. Removed in Kubb v6.
 */
export type KubbBuildStartContext = FilesContext & {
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
   * To observe individual schemas and operations, use a plugin's visit hooks.
   *
   * @deprecated Read `input.meta` in the result of `kubb.generate()`. Removed in Kubb v6.
   */
  meta: InputMeta | undefined
  /**
   * How many schemas and operations the parsed document holds, the totals for a progress display.
   *
   * @deprecated Count `input.schemas` and `input.operations` in the result of `kubb.generate()`. Removed in Kubb v6.
   */
  nodeCounts: { schemas: number; operations: number }
  /**
   * Looks up a registered plugin by name, typed by the plugin registry.
   *
   * @deprecated Read `config.plugins`. Removed in Kubb v6.
   */
  getPlugin<TName extends PluginName>(name: TName): Plugin<ResolvePluginOptions<TName>> | undefined
}

/**
 * @deprecated Use `KubbPluginsDoneContext` of `kubb:plugins:done`. Removed in Kubb v6.
 */
export type KubbPluginsEndContext = FilesContext & {
  /**
   * Resolved configuration for this build.
   */
  config: Config
}

/**
 * @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6.
 */
export type KubbBuildEndContext = {
  /**
   * All files generated during this build.
   */
  files: Array<FileNode>
  /**
   * Resolved configuration for this build.
   */
  config: Config
  /**
   * Absolute path to the output directory.
   */
  outputDir: string
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbLifecycleStartContext = {
  /**
   * Current Kubb version string.
   */
  version: string
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbGenerationStartContext = {
  /**
   * Resolved configuration for this generation run.
   */
  config: Config
}

/**
 * @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6.
 */
export type KubbGenerationEndContext = {
  /**
   * Resolved configuration for this generation run.
   */
  config: Config
  /**
   * Read-only view of the files written during this build.
   * Reads go directly to `config.storage`, nothing extra is held in memory.
   *
   * @example Read a generated file
   * `const code = await storage.readItem('/src/gen/pet.ts')`
   *
   * @example Walk every generated file
   * ```ts
   * for (const path of await storage.readKeys()) {
   *   const code = await storage.readItem(path)
   * }
   * ```
   *
   * @deprecated Read `files` instead. Removed in Kubb v6.
   */
  storage: Storage
  /**
   * The files this build generated. A written file is on disk at `file.path`. With `output.write: false`
   * nothing is on disk, and each file carries its printed `text`.
   *
   * @example Read a generated file of a run that wrote nothing
   * `const code = files.find((file) => file.path === '/src/gen/pet.ts')?.text`
   */
  files?: Array<GeneratedFile>
  /**
   * Diagnostics collected during the build: error/warning/info problems plus a
   * `performance` diagnostic per plugin. The end-of-run summary derives its failure counts
   * and per-plugin timings from these. Set by the CLI runner, omitted by other callers.
   */
  diagnostics?: Array<Diagnostic>
  /**
   * `'success'` when all plugins completed without errors, `'failed'` otherwise.
   */
  status?: 'success' | 'failed'
  /**
   * High-resolution start time from `process.hrtime()`, used to compute the elapsed time.
   */
  hrStart?: [number, number]
  /**
   * Total number of files created during this run.
   */
  filesCreated?: number
}

/**
 * A human-readable message with optional detail, as carried by `kubb:info`, `kubb:success`, and `kubb:warn`.
 *
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbMessageContext = {
  /**
   * Human-readable message.
   */
  message: string
  /**
   * Optional supplementary detail.
   *
   * @deprecated Kubb v6 puts it in `message`. Removed in Kubb v6.
   */
  info?: string
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbErrorContext = {
  /**
   * The caught error.
   */
  error: Error
  /**
   * Optional structured metadata for additional context.
   */
  meta?: Record<string, unknown>
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbDiagnosticContext = {
  /**
   * The structured diagnostic to render: a build problem or a version-update notice.
   */
  diagnostic: ProblemDiagnostic | UpdateDiagnostic
}

/**
 * @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6.
 */
export type KubbGenerationSummaryContext = {
  duration: number
  fileCount: number
  /**
   * @deprecated Read `errors`. Removed in Kubb v6.
   */
  failedPlugins: number
  status: 'success' | 'failed'
  /**
   * How many error problems the run reported.
   */
  errors: number
  /**
   * How many warning problems the run reported.
   */
  warnings: number
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbFilesProcessingStartContext = {
  /**
   * Files about to be serialized and written.
   */
  files: Array<FileNode>
}

/**
 * @deprecated Use `KubbFileProcessedContext` of `kubb:file:processed`. Removed in Kubb v6.
 */
export type KubbFileProcessingUpdate = {
  /**
   * Number of files processed so far in this batch.
   */
  processed: number
  /**
   * Total number of files in this batch.
   */
  total: number
  /**
   * Completion percentage, `0` to `100`.
   */
  percentage: number
  /**
   * The file that was just processed.
   */
  file: FileNode
  /**
   * Resolved configuration for this build.
   */
  config: Config
}

/**
 * @deprecated Use `KubbFileProcessedContext` of `kubb:file:processed`. Removed in Kubb v6.
 */
export type KubbFilesProcessingUpdateContext = {
  /**
   * All files processed in this flush chunk.
   */
  files: Array<KubbFileProcessingUpdate>
}

export type KubbFileProcessedContext = {
  /**
   * The file that was just parsed and handed to the storage. `text` is the parsed content, before the storage trims it or
   * an output pass such as a formatter rewrites it.
   */
  file: FileNode & { text: string }
  /**
   * The same as `file.text`.
   *
   * @deprecated Read `file.text`. Removed in Kubb v6.
   */
  source: string
  /**
   * What the storage held at `file.path` before the write, or `null` when the path was missing or `output.clean` emptied its folder.
   *
   * @deprecated Read the files in `kubb:plugins:done`, before Kubb writes them. Removed in Kubb v6.
   */
  stored?: string | null
}

/**
 * @deprecated Read the result of `kubb.generate()`. Removed in Kubb v6.
 */
export type KubbFilesProcessingEndContext = {
  /**
   * All files that were serialized in this batch.
   */
  files: Array<FileNode>
  /**
   * Paths of the files the storage already held with the same content, so they were not written.
   */
  unchanged: Array<string>
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbCommandStartContext = {
  /**
   * Optional identifier for correlating start/end hooks.
   */
  id?: string
  /**
   * The shell command that is about to run.
   */
  command: string
  /**
   * Optional label for the command, shown in the CLI output when set.
   */
  name?: string
  /**
   * Parsed argument list, when available.
   */
  args?: ReadonlyArray<string>
}

/**
 * Emitted for each line streamed from a command's stdout or stderr while it runs.
 * A logger correlates the line to its active UI element via `id`.
 *
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbCommandLineContext = {
  /**
   * Identifier matching the corresponding `kubb:command:start` event.
   */
  id: string
  /**
   * A single streamed stdout line, without its trailing newline.
   */
  line: string
}

/**
 * @deprecated The payload of a hook that Kubb v6 replaces with an event. Removed in Kubb v6.
 */
export type KubbCommandEndContext = KubbCommandStartContext & CommandResult

/**
 * @deprecated Use `KubbCommandStartContext` instead. Removed in Kubb v6.
 */
export type KubbHookStartContext = KubbCommandStartContext

/**
 * @deprecated Use `KubbCommandLineContext` instead. Removed in Kubb v6.
 */
export type KubbHookLineContext = KubbCommandLineContext

/**
 * @deprecated Use `KubbCommandEndContext` instead. Removed in Kubb v6.
 */
export type KubbHookEndContext = KubbCommandEndContext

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

/**
 * Full output produced by a successful or failed build.
 *
 * @deprecated Read the result of `kubb.generate()` instead. Removed in Kubb v6.
 */
export type BuildOutput = {
  /**
   * Structured diagnostics collected during the build: error/warning/info problems
   * (each with a code, severity, and where known a JSON-pointer location) plus a
   * `performance` diagnostic per plugin. Includes a top-level diagnostic when the build
   * threw before completing. Use {@link Diagnostics.hasError} to test for failure.
   */
  diagnostics: Array<Diagnostic>
  /**
   * All files generated during this build.
   */
  files: Array<FileNode>
  /**
   * The plugin driver that ran this build, disposed: only `plugins` and `config` keep their values.
   * @deprecated Read `files`, `input`, and `storage` instead. Kubb v6 removes this field.
   */
  driver: Driver
  /**
   * The parsed spec the build generated from, `null` when there was none to parse.
   */
  input: InputNode | null
  /** The source document the adapter parsed `input` from, such as the bundled OpenAPI document, or `null` without one. */
  document: unknown
  /**
   * The files and URLs the adapter read for this build's spec, such as the ones external `$ref`s point at.
   * `undefined` when the adapter does not track them or nothing was parsed.
   */
  sources?: Array<string>
  /**
   * The configured `Storage` backend, for reading back a generated file's final content.
   * Use `files` to list what this build produced.
   *
   * @example Read a generated file
   * `const code = await buildOutput.storage.readItem('/src/gen/pet.ts')`
   */
  storage: Storage
}
