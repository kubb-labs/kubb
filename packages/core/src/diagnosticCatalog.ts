import type { ValueOf } from '@internals/utils'
import { version } from '../package.json'
/**
 * Every diagnostic code with its docs entry: a short title, what triggers it, and how to resolve
 * it. The source of truth for {@link diagnosticCode}, and the kubb.dev `/reference/diagnostics`
 * sections mirror it.
 */
const diagnosticCatalog = {
  unknown: {
    code: 'KUBB_UNKNOWN',
    title: 'Unknown error',
    cause: 'An error was thrown without a stable Kubb code, so it is reported as-is.',
    fix: 'Read the underlying message and stack. If it comes from a plugin or adapter, check its configuration; otherwise report it as a possible Kubb bug.',
  },
  inputNotFound: {
    code: 'KUBB_INPUT_NOT_FOUND',
    title: 'Input not found',
    cause:
      'The file set as `input` (or passed as `kubb generate PATH`) could not be read. A URL reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE` instead.',
    fix: 'Check that the path exists and is readable, then set it as `input` or pass it on the CLI.',
  },
  inputRequestFailed: {
    code: 'KUBB_INPUT_REQUEST_FAILED',
    title: 'Input request failed',
    cause: 'A URL set as `input` (or reached through a `$ref`) answered with a 4xx or 5xx status instead of the document.',
    fix: 'Open the URL to see what the server returns. A 401 or 403 needs credentials Kubb does not send, so download the document and point `input` at the local file. A 404 means the path is wrong, and a 5xx means the server itself failed.',
  },
  inputUnreachable: {
    code: 'KUBB_INPUT_UNREACHABLE',
    title: 'Input unreachable',
    cause:
      'A URL set as `input` (or reached through a `$ref`) never answered, so the request failed before a status came back. A refused connection, an unknown host, an expired certificate, and a timeout all land here.',
    fix: 'Check that the host is running and reachable from this machine. For a local server, start it and confirm the port matches the one in `input`.',
  },
  gitInputFailed: {
    code: 'KUBB_GIT_INPUT_FAILED',
    title: 'Git input failed',
    cause:
      'A git `input` (`git+<repo>#<ref>:<path>`) is malformed, or `git` could not fetch it: git is not installed, the repository or ref does not exist, or the credentials were refused.',
    fix: 'Write the input as `git+<repo>#<ref>:<path>`. Run `git fetch --depth 1 <repo> <ref>` yourself to see the git error, and set up a credential helper or SSH key for a private repository.',
  },
  inputRequired: {
    code: 'KUBB_INPUT_REQUIRED',
    title: 'Input required',
    cause: 'An adapter is configured but no `input` was provided.',
    fix: 'Set `input` to a file path, a URL, an inline spec (JSON/YAML string), or a parsed object in your Kubb config.',
  },
  legacyInput: {
    code: 'KUBB_LEGACY_INPUT',
    title: 'Legacy input shape',
    cause: '`input` is a `{ path }` or `{ data }` wrapper, which v4 used to point at a document and v5 reads as the document itself.',
    fix: 'Unwrap it: `input: { path: "./petStore.yaml" }` becomes `input: "./petStore.yaml"`, and `input: { data: spec }` becomes `input: spec`.',
  },
  invalidDocument: {
    code: 'KUBB_INVALID_DOCUMENT',
    title: 'Invalid document',
    cause: 'The `input` has a syntax error, or the adapter cannot read it. `adapterOas` needs an `openapi` or `swagger` version it can upgrade to OpenAPI 3.1.',
    fix: 'Fix the syntax at the reported line, and check that `input` points at the spec and not an HTML page. For `adapterOas`, point `input` at a Swagger 2.0 or OpenAPI 3.0, 3.1, or 3.2 document. For another spec, set its `adapter`. Check that a passed object is the spec itself rather than a wrapper around it.',
  },
  invalidSpec: {
    code: 'KUBB_INVALID_SPEC',
    title: 'Invalid spec',
    cause: 'The document does not pass OpenAPI schema validation. Kubb still generates from it, but the output can be incomplete or wrong.',
    fix: 'Fix the reported problem in the spec. Run `kubb validate` to list every error, or set `validate: false` on the adapter to skip the check.',
  },
  refNotFound: {
    code: 'KUBB_REF_NOT_FOUND',
    title: 'Reference not found',
    cause: 'A `$ref` could not be resolved in the source document.',
    fix: 'Add the missing definition (for example under `components.schemas`) or fix the `$ref`. Run `kubb validate` to check the spec.',
  },
  accessRefused: {
    code: 'KUBB_ACCESS_REFUSED',
    title: 'Access refused',
    cause:
      'The `security` rules of this run do not allow a local file or a host, most often one that a `$ref` points at. A secret file such as `.env` or a key is always refused. A file outside the project or a host that is not public is refused unless `security` allows it.',
    fix: 'Inline the schema, or move it to a file inside the project that is not a secret file. When the message says a folder or host is not allowed, add it to `read.allow` or `net.allow`. A deny rule cannot be lifted this way.',
  },
  invalidServerVariable: {
    code: 'KUBB_INVALID_SERVER_VARIABLE',
    title: 'Invalid server variable',
    cause: 'A server variable value is not allowed by its `enum`.',
    fix: 'Use one of the values listed in the server variable `enum`, or update the spec.',
  },
  pluginNotFound: {
    code: 'KUBB_PLUGIN_NOT_FOUND',
    title: 'Plugin not found',
    cause: 'A plugin that another plugin depends on is missing from the config.',
    fix: 'Add the required plugin to the `plugins` array in kubb.config.ts, or remove the dependency on it.',
  },
  incompatibleExtension: {
    code: 'KUBB_INCOMPATIBLE_EXTENSION',
    title: 'Incompatible extension',
    cause: 'An extension sets `meta.compatibility.kubb` or `meta.compatibility.node` to a range the running Kubb or Node.js version does not satisfy.',
    fix: 'Upgrade Kubb or Node.js to a version in the range, or install a version of the extension that supports your current Kubb and Node.js.',
  },
  missingDependency: {
    code: 'KUBB_MISSING_DEPENDENCY',
    title: 'Missing dependency',
    cause: 'A plugin lists another plugin in its `dependencies` record without `optional: true`, and the config does not include it.',
    fix: 'Add the missing plugin to the `plugins` array in kubb.config.ts.',
  },
  incompatibleDependency: {
    code: 'KUBB_INCOMPATIBLE_DEPENDENCY',
    title: 'Incompatible dependency',
    cause: "A plugin's `dependencies` record sets a `version` range, and the configured plugin's `meta.version` falls outside it.",
    fix: 'Install a version of the dependency inside the range, or a version of the dependent plugin that supports the installed dependency.',
  },
  pluginFailed: {
    code: 'KUBB_PLUGIN_FAILED',
    title: 'Plugin failed',
    cause: 'A plugin threw while generating, or reported an error through `ctx.error`.',
    fix: 'Check the plugin options and the node at `at:`. If it is a bug, report it with the stack at `report:`.',
  },
  adapterFailed: {
    code: 'KUBB_ADAPTER_FAILED',
    title: 'Adapter failed',
    cause: 'The adapter threw an unexpected error while parsing the input.',
    fix: 'Check the input and the adapter options. If it is a bug, report it with the stack at `report:`.',
  },
  parserFailed: {
    code: 'KUBB_PARSER_FAILED',
    title: 'Parser failed',
    cause: 'A parser threw an unexpected error while printing a generated file.',
    fix: 'Check the parser options. If it is a bug, report it with the stack at `report:`.',
  },
  pluginWarning: {
    code: 'KUBB_PLUGIN_WARNING',
    title: 'Plugin warning',
    cause: 'A plugin reported a non-fatal warning through `ctx.warn`.',
    fix: 'Review the message. It does not fail the build; adjust the plugin options or input if the warning is unwanted.',
  },
  pluginInfo: {
    code: 'KUBB_PLUGIN_INFO',
    title: 'Plugin info',
    cause: 'A plugin reported an informational message through `ctx.info`.',
    fix: 'Informational only. No action is required.',
  },
  noContext: {
    code: 'KUBB_NO_CONTEXT',
    title: 'No plugin context',
    cause:
      'A function that finds the running plugin, such as `useKubb()`, ran outside a plugin hook, a setup function such as `setOptions()` ran in a hook other than `setup` and `kubb:plugin:setup`, or a function from a plugin framework ran for a plugin that framework did not define.',
    fix: 'Read the build from the `ctx` argument of `setup`, a hook or a template. Return what a setup function registers from `setup`. If the message names a `defineExtension` to import, define the plugin with it.',
  },
  movedToKit: {
    code: 'KUBB_MOVED_TO_KIT',
    title: 'API moved to kubb/kit',
    cause:
      'Code called a resolver, generator or macro helper, such as `defineResolver` or `addGenerator`, from `@kubb/core`. These moved to `@kubb/kit`, and `@kubb/kit` 5.23.1 still imports them from core.',
    fix: 'Import the helper from `kubb/kit`. If a plugin triggers it, run `pnpm update "@kubb/*"` so every @kubb package is on one version.',
  },
  unsupportedFormat: {
    code: 'KUBB_UNSUPPORTED_FORMAT',
    title: 'Unsupported format',
    cause: 'A schema uses a `format` Kubb does not map to a specific type, so it falls back to the base type.',
    fix: 'Use a format Kubb supports, or handle the custom format with a parser or plugin.',
  },
  inferredType: {
    code: 'KUBB_INFERRED_TYPE',
    title: 'Inferred type',
    cause: 'A schema has no `type`, so Kubb reads it as a string or number from keywords such as `minLength`, `pattern`, `minimum`, or `contentMediaType`.',
    fix: 'Add `type` to the schema so the type does not depend on its keywords.',
  },
  aliasCycle: {
    code: 'KUBB_ALIAS_CYCLE',
    title: 'Alias cycle',
    cause: 'Schemas that only `$ref` each other form a loop, so none of them has a shape to generate. Kubb resolves them to `unknown`.',
    fix: 'Break the loop by giving one of the schemas a real definition, or remove the `$ref` that closes it.',
  },
  duplicateDiscriminator: {
    code: 'KUBB_DUPLICATE_DISCRIMINATOR',
    title: 'Duplicate discriminator value',
    cause:
      'Two or more `oneOf`/`anyOf` members pin the `discriminator` property to the same value, so the value cannot pick a branch. Zod `z.discriminatedUnion` throws on the first parse of such a union.',
    fix: 'Give each member its own discriminator value, or drop the `discriminator` so the members are matched by shape.',
  },
  duplicateOperationId: {
    code: 'KUBB_DUPLICATE_OPERATION_ID',
    title: 'Duplicate operationId',
    cause:
      'Two operations share an `operationId`, declared or generated from the method and path. A generated id replaces each `/` and `-` in the path with `-`, so `/a-b` and `/a/b` get the same one. Kubb adds a `_2`, `_3`, … suffix to each later one.',
    fix: 'Give each operation its own `operationId`.',
  },
  deprecated: {
    code: 'KUBB_DEPRECATED',
    title: 'Deprecated',
    cause: 'An extension uses an API that Kubb v6 removes, or a referenced schema is marked `deprecated`.',
    fix: 'Update the extension, or move off the deprecated schema. To hide the message, add `KUBB_DEPRECATED` to `diagnostics.ignore` in kubb.config.ts.',
  },
  adapterRequired: {
    code: 'KUBB_ADAPTER_REQUIRED',
    title: 'Adapter required',
    cause: 'An action needs an adapter but none is configured.',
    fix: 'Set `adapter` in kubb.config.ts, for example `adapterOas()`.',
  },
  pathTraversal: {
    code: 'KUBB_PATH_TRAVERSAL',
    title: 'Path traversal',
    cause: 'A resolved output path escaped the output directory, which can stem from a path traversal in the spec or a misconfigured `group.name`.',
    fix: 'Keep generated paths within the output directory. Review the `group.name` function and the names coming from the spec.',
  },
  outsideOutput: {
    code: 'KUBB_OUTSIDE_OUTPUT',
    title: 'File outside the output folder',
    cause: 'A plugin wrote a file outside `output.path` and `shared.path`. Kubb still writes it, but `output.clean` never removes it.',
    fix: 'Check the plugin `output.path` and the `group.name` function, and keep every generated path inside `output.path`.',
  },
  cleanRoot: {
    code: 'KUBB_CLEAN_ROOT',
    title: 'Clean targets the project root',
    cause:
      '`output.clean` is enabled and `output.path` resolves to the project root or a parent of it, so cleaning would delete `kubb.config` and every source file.',
    fix: 'Point `output.path` at a subdirectory such as `./src/gen` so clean only removes generated code, or disable `output.clean`.',
  },
  invalidConfig: {
    code: 'KUBB_INVALID_CONFIG',
    title: 'Invalid config',
    cause:
      'The config file does not export a config object or a non-empty array of them, the config has no `output.path`, or `output.format` or `output.lint` names a tool Kubb does not know, such as a typo in a JavaScript config.',
    fix: "Export `defineConfig({ ... })`, or a function that returns one. Set `output.path` to the folder to generate into, and set `output.format` and `output.lint` to `'auto'`, `false`, or a tool the message lists.",
  },
  invalidTree: {
    code: 'KUBB_INVALID_TREE',
    title: 'Invalid tree',
    cause: 'The tree an adapter returned breaks a rule plugins rely on, such as a ref to a missing schema. Only `assertTree` from `kubb/kit` reports it.',
    fix: 'Fix the `parse` method of the adapter. The message lists where each problem is.',
  },
  invalidPluginOptions: {
    code: 'KUBB_INVALID_PLUGIN_OPTIONS',
    title: 'Invalid plugin options',
    cause:
      "A plugin was configured with options that cannot be honored, for example a single-file output (`output.mode: 'file'`, or an `output.path` with a file extension) paired with a `group` option.",
    fix: "Fix the plugin options. A single-file output has nothing to group, so remove the `group` option, give `output.path` a directory name, or set `output.mode: 'directory'`.",
  },
  postGenerateFailed: {
    code: 'KUBB_POST_GENERATE_FAILED',
    title: 'Post-generate command failed',
    cause: 'A post-generate command (`output.postGenerate`) exited with a non-zero status.',
    fix: 'Check the command is installed and correct, and run it manually to see the error.',
  },
  formatFailed: {
    code: 'KUBB_FORMAT_FAILED',
    title: 'Format failed',
    cause: 'The formatter pass over the generated files failed.',
    fix: 'Check the formatter (oxfmt, biome, prettier, or bun) is installed and its config is valid, then run it manually on the output.',
  },
  lintFailed: {
    code: 'KUBB_LINT_FAILED',
    title: 'Lint failed',
    cause: 'The linter pass over the generated files failed.',
    fix: 'Check the linter (oxlint, biome, eslint, or bun) is installed and its config is valid, then run it manually on the output.',
  },
  sharedFileMismatch: {
    code: 'KUBB_SHARED_FILE_MISMATCH',
    title: 'Shared file mismatch',
    cause: 'Configs that use the same `shared.path` generated different content for the same shared file, so the last config to write it wins.',
    fix: 'Give the configs that use the same `shared.path` the same plugin options and banner.',
  },
  outputPassesSkipped: {
    code: 'KUBB_OUTPUT_PASSES_SKIPPED',
    title: 'Output passes skipped',
    cause:
      '`output.format`, `output.lint`, or `output.postGenerate` is set, but the `storage` is not named `fs`, so Kubb cannot tell that the files are on disk. It skips those passes and the output manifest.',
    fix: 'Run the tools yourself after the build, or remove the options. A custom storage that writes `output.path` to disk can use the name `fs`.',
  },
  barrelDuplicateExport: {
    code: 'KUBB_BARREL_DUPLICATE_EXPORT',
    title: 'Duplicate barrel export',
    cause: 'Two generated modules export the same name, so the barrel cannot re-export both.',
    fix: 'Rename one of the colliding declarations, or configure the plugin resolver to produce distinct names.',
  },
  inlineFailed: {
    code: 'KUBB_INLINE_FAILED',
    title: 'Inline definition failed',
    cause: 'A file imports a name from a file whose sources are all inline, and that name could not be inlined.',
    fix: 'Give every name the file imports an inline definition, register a parser with inline support for its extension, or stop marking the source as inline.',
  },
  internalError: {
    code: 'KUBB_INTERNAL_ERROR',
    title: 'Internal error',
    cause: 'Kubb hit a state it does not expect. This is a bug in Kubb, not in your config.',
    fix: 'Rerun with `--verbose` to get the stack. Then report it at https://github.com/kubb-labs/kubb/issues with the spec and config that trigger it.',
  },
  studioRefused: {
    code: 'KUBB_STUDIO_REFUSED',
    title: 'Kubb Studio refused the runner',
    cause:
      'Kubb Studio did not accept the pairing code or the runner token. A code works once and for 5 minutes, and a token stops working once it expires or is revoked.',
    fix: 'A runner an MCP client paired needs a new code from the `kubb_start_runner` tool. Any other runner pairs again with `kubb studio pair`.',
  },
  configNotFound: {
    code: 'KUBB_CONFIG_NOT_FOUND',
    title: 'Config not found',
    cause:
      'No `kubb.config.*` or `.kubbrc.*` file was found in the folder, its `.config/` and `configs/` folders, or any parent folder, and no `--config` path was passed.',
    fix: 'Run `kubb init` to create a config, or pass its path with `--config`.',
  },
  configFailed: {
    code: 'KUBB_CONFIG_FAILED',
    title: 'Config failed to load',
    cause: 'The config file threw while it was loaded, or exports no configuration.',
    fix: 'Fix the error the config file throws, shown under `caused by:`, and check that it exports a config or a list of configs.',
  },
  configEditFailed: {
    code: 'KUBB_CONFIG_EDIT_FAILED',
    title: 'Config edit failed',
    cause:
      'Kubb could not change the config file safely, for example to add, remove, or turn off a plugin. The file shape is one it cannot edit without losing code.',
    fix: 'Make the change in the config file by hand. The message names the edit and why it was refused.',
  },
  invalidArgument: {
    code: 'KUBB_INVALID_ARGUMENT',
    title: 'Invalid argument',
    cause: 'A command-line flag, argument, or environment variable is missing, or has a value the command cannot use.',
    fix: 'Pass the value the message asks for. Run the command with `--help` to see its flags.',
  },
  insecureUrl: {
    code: 'KUBB_INSECURE_URL',
    title: 'Insecure URL',
    cause: 'A URL that Kubb sends credentials to or installs packages from uses plain `http://` on a host that is not this machine, or has no usable hostname.',
    fix: 'Use an `https://` URL. Plain `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`.',
  },
  integrityMismatch: {
    code: 'KUBB_INTEGRITY_MISMATCH',
    title: 'Integrity mismatch',
    cause:
      'The package registry the project installs from lists another tarball hash for an extension version than the one the Kubb extension registry reviewed. A mirror or proxy may serve a changed package.',
    fix: 'Check the registry in `.npmrc` or the package manager config. Install the extension from a registry that serves the reviewed tarball, or ask the mirror owner why the hash differs.',
  },
  registryFailed: {
    code: 'KUBB_REGISTRY_FAILED',
    title: 'Registry failed',
    cause: 'The extension registry answered with no usable list of extensions.',
    fix: 'Check that `KUBB_REGISTRY` points at a Kubb registry, or unset it to use https://kubb.dev/registry.',
  },
  moduleNotFound: {
    code: 'KUBB_MODULE_NOT_FOUND',
    title: 'Module not found',
    cause: 'A package that Kubb or an extension loads at run time is not installed, or is installed in a version that does not work.',
    fix: 'Install the package the message names in the project, then run Kubb again. The `caused by:` line shows the load error.',
  },
  renderFailed: {
    code: 'KUBB_RENDER_FAILED',
    title: 'Render failed',
    cause:
      'A JSX template returned something Kubb cannot turn into files: loose text outside `<Code>` or `<Raw>`, a Promise from an `async` component, or an element from another JSX runtime such as React.',
    fix: 'Keep components synchronous and return Kubb elements. Set `jsxImportSource` to `kubb/jsx` (or `@kubb/renderer-jsx` without the `kubb` package), and wrap text in `<Code>` or `<Raw>`.',
  },
  studioBuildFailed: {
    code: 'KUBB_STUDIO_BUILD_FAILED',
    title: 'Studio build failed',
    cause:
      '`kubb studio build` could not package the generated files: the package is over the size limit, two files map to the same path, a path is too long, or the `dist` build failed.',
    fix: 'Follow the fix in the message. Generate fewer files with `include` or `exclude`, or rename the files that clash.',
  },
  studioNotPaired: {
    code: 'KUBB_STUDIO_NOT_PAIRED',
    title: 'Not paired with Kubb Studio',
    cause: 'This machine holds no runner token for the Kubb Studio URL, and it cannot pair here, for example in CI.',
    fix: 'Run `kubb studio pair` on a machine with a browser. In CI, use `kubb studio build` or set `KUBB_STUDIO_PAIRING_CODE`.',
  },
  studioWorkerFailed: {
    code: 'KUBB_STUDIO_WORKER_FAILED',
    title: 'Studio background worker failed',
    cause: 'The `kubb studio start` background worker could not start, stop, or be verified, or it is already running for this project.',
    fix: 'Check `worker.log` (`kubb studio start` prints its path). Run `kubb studio stop` before `kubb studio run`. Set `KUBB_STUDIO_CONTROL_PORT` when another program holds the worker port.',
  },
  studioProtocol: {
    code: 'KUBB_STUDIO_PROTOCOL',
    title: 'Unexpected Kubb Studio response',
    cause: 'Kubb Studio answered a pairing or token request without the fields the runner needs.',
    fix: 'Try again later. If it keeps failing, check the Kubb Studio status and update `@kubb/cli`.',
  },
  studioIncompatible: {
    code: 'KUBB_STUDIO_INCOMPATIBLE',
    title: 'Runner too old for Kubb Studio',
    cause: 'Kubb Studio closed the connection because it needs a newer runner protocol than this Kubb version speaks.',
    fix: 'Upgrade `kubb` in the project, or pull the latest `kubblabs/kubb-runner` image, then connect again.',
  },
  studioCommandRefused: {
    code: 'KUBB_STUDIO_COMMAND_REFUSED',
    title: 'Studio command refused',
    cause: 'The runner refused a command from Kubb Studio: a permission is missing, another command is running, or the request is invalid.',
    fix: 'Read the message. Grant a missing permission with `kubb studio permissions`, or wait for the running command to finish.',
  },
  performance: {
    code: 'KUBB_PERFORMANCE',
    title: 'Performance',
    cause: 'Not a failure. Records the time a plugin spent in its `kubb:plugin:start` and visit hooks.',
    fix: 'No action. This is an informational metric.',
  },
  updateAvailable: {
    code: 'KUBB_UPDATE_AVAILABLE',
    title: 'Update available',
    cause: 'A newer Kubb version is published on npm than the one running.',
    fix: 'Update the `kubb` package with your package manager, then run `kubb update` for the extensions.',
  },
} as const satisfies Record<string, { code: `KUBB_${string}`; title: string; cause: string; fix: string }>

/**
 * Stable codes Kubb attaches to a `Diagnostic`, derived from {@link diagnosticCatalog}. Reference
 * these instead of inlining the string at a throw site.
 */
export const diagnosticCode = Object.fromEntries(Object.entries(diagnosticCatalog).map(([key, { code }]) => [key, code])) as {
  readonly [K in keyof typeof diagnosticCatalog]: (typeof diagnosticCatalog)[K]['code']
}

/**
 * Union of the stable {@link diagnosticCode} values.
 */
export type DiagnosticCode = ValueOf<typeof diagnosticCode>

/**
 * Docs major version, derived from the package version so the link tracks the published major.
 */
const docsMajor = version.split('.')[0] ?? '5'

const docsByCode = new Map<DiagnosticCode, ValueOf<typeof diagnosticCatalog>>(Object.values(diagnosticCatalog).map((doc) => [doc.code, doc]))

/** The kubb.dev docs URL for a diagnostic code. Backs `Diagnostics.docsUrl`. */
export function docsUrl(code: string): string {
  const slug = code.toLowerCase().replaceAll('_', '-')
  return `https://kubb.dev/docs/${docsMajor}.x/reference/diagnostics#${slug}`
}

/** The catalog entry for a code. Backs `Diagnostics.explain`. */
export function explain(code: DiagnosticCode): ValueOf<typeof diagnosticCatalog> {
  return docsByCode.get(code)!
}
