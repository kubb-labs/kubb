---
layout: doc
title: Diagnostics - Kubb error codes and fixes
description: Reference for every Kubb diagnostic code, with its severity, cause, and fix, plus the terminal, plain, and JSON formats Kubb reports them in.
outline:
  - 2
  - 3
order: 7
navigation:
  title: Diagnostics
  icon: i-iconoir-warning-triangle
---

# Diagnostics

A Kubb diagnostic names the problem, its place in the spec, the fix, and a stable code that links to its entry here. The [plain output](/docs/5.x/reference/commands/generate#plain-output) for CI, pipes, and AI agents also names a reporting plugin in brackets.

| Severity | Effect                                            |
| -------- | ------------------------------------------------- |
| Error    | Fails the run. `kubb generate` exits with code 1. |
| Warning  | Reported. The run continues.                      |
| Info     | Advisory. Never fails the run.                    |

To hide a warning or info code, list it in [`diagnostics.ignore`](/docs/5.x/reference/configuration#diagnostics). Errors cannot be hidden.

## Crashes {#crashes}

`KUBB_ADAPTER_FAILED`, `KUBB_PARSER_FAILED`, `KUBB_PLUGIN_FAILED`, `KUBB_INTERNAL_ERROR`, and `KUBB_UNKNOWN` mark a crash. Report it with the stack, from the plain format, `--verbose`, or `--reporter json`, and a reproducing spec fragment. An extension with [`meta.issues`](/docs/5.x/reference/kit/extensions#meta) gets a `report:` link.

## Errors

### KUBB_ACCESS_REFUSED {#kubb-access-refused}

The `security` rules refuse a file or host requested by a `$ref`, a URL or git `input`, or the CLI. Secret files, such as `.env`, are always refused, and files outside the project or non-public hosts unless allowed.

**Fix:** Move the file into the project, inline the schema, serve it publicly, or add it to `read.allow` or `net.allow` in [`security`](/docs/5.x/reference/security). A deny rule cannot be lifted.

### KUBB_ADAPTER_FAILED {#kubb-adapter-failed}

The adapter crashed while parsing the input. Errors it reports on purpose keep their own code.

**Fix:** Check the input and adapter options, or report the [crash](#crashes).

### KUBB_ADAPTER_REQUIRED {#kubb-adapter-required}

`@kubb/plugin-redoc` runs without the OpenAPI adapter, or `kubb validate` reads an entry with no adapter. This happens only with a custom adapter, a config without `defineConfig`, or `createKubb` from `@kubb/core`.

**Fix:** Set `adapter: adapterOas()`.

### KUBB_BARREL_DUPLICATE_EXPORT {#kubb-barrel-duplicate-export}

Two files in one barrel folder export the same name. The barrel keeps the first, and the run fails. A type and a value may share a name.

**Fix:** Rename one, change the [resolver](/docs/5.x/reference/plugin-options#resolver), or split the output folders.

### KUBB_CLEAN_ROOT {#kubb-clean-root}

`output.path` or `shared.path` is the project root or a parent of it, so `output.clean` would delete the source.

**Fix:** Point the path at a generated folder such as `./src/gen`, or turn off `output.clean`.

### KUBB_CONFIG_EDIT_FAILED {#kubb-config-edit-failed}

Kubb could not safely edit the config, such as to add a plugin.

**Fix:** Edit it by hand, as the message explains.

### KUBB_CONFIG_FAILED {#kubb-config-failed}

The config file threw while loading, or exports no configuration.

**Fix:** Fix the error under `caused by:`, and export a config or a list of configs.

### KUBB_CONFIG_NOT_FOUND {#kubb-config-not-found}

Without `--config`, Kubb found no `kubb.config.*` or `.kubbrc.*` in the folder, its `.config/` or `configs/` subfolder, or a parent.

**Fix:** Run [`kubb init`](/docs/5.x/reference/commands/init), or pass `--config`.

### KUBB_FORMAT_FAILED {#kubb-format-failed}

The [`output.format`](/docs/5.x/reference/configuration#outputformat) tool failed. Kubb still writes the files.

**Fix:** Run the formatter on the output folder to see the error.

### KUBB_GIT_INPUT_FAILED {#kubb-git-input-failed}

A [git `input`](/docs/5.x/reference/configuration#input) is malformed, `git` is missing, the repository or ref does not exist, or the credentials were refused.

**Fix:** Use `git+<repo>#<ref>:<path>`. Run `git fetch --depth 1 <repo> <ref>` to see the error. A private repository needs a credential helper or SSH key.

### KUBB_INCOMPATIBLE_DEPENDENCY {#kubb-incompatible-dependency}

A plugin's `meta.version` is outside the `version` range in another plugin's `dependencies`.

**Fix:** Install a version of either plugin that fits the range.

### KUBB_INCOMPATIBLE_EXTENSION {#kubb-incompatible-extension}

An extension's `meta.compatibility.kubb` or `.node` range excludes the running version, at run time or in `kubb add`.

**Fix:** Upgrade Kubb or Node.js, or install a compatible extension version.

### KUBB_INLINE_FAILED {#kubb-inline-failed}

Kubb skips an all-inline file: an imported name has no inline definition, refers to itself, or no parser supports inlining. One diagnostic lists every case.

**Fix:** Add an inline definition, register a parser with inline support, or stop marking the source as inline.

### KUBB_INPUT_NOT_FOUND {#kubb-input-not-found}

Kubb cannot read the `input` file or the `kubb generate <path>` path. A URL reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE` instead.

**Fix:** Check the file is readable. A relative path resolves against [`root`](/docs/5.x/reference/configuration#root).

### KUBB_INPUT_REQUEST_FAILED {#kubb-input-request-failed}

A URL `input` or `$ref` answers 4xx or 5xx. Extension commands report it for an invalid registry index, and Studio commands for a failed Studio request.

**Fix:** Open the URL. Kubb sends no credentials, so for 401 or 403, use a local copy.

### KUBB_INPUT_REQUIRED {#kubb-input-required}

An adapter is set, but `input` is empty.

**Fix:** Set [`input`](/docs/5.x/reference/configuration#input).

### KUBB_INPUT_UNREACHABLE {#kubb-input-unreachable}

A URL `input`, `$ref` URL, or the registry never answered, due to the cause the message names, such as an unknown host, expired certificate, or timeout.

**Fix:** Check the host is reachable through any VPN or proxy, or the local server's port.

### KUBB_INSECURE_URL {#kubb-insecure-url}

A URL that gets credentials or installs packages uses `http://` to another machine, or an IP address instead of a hostname.

**Fix:** Use `https://`. `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`.

### KUBB_INTERNAL_ERROR {#kubb-internal-error}

A bug in Kubb.

**Fix:** Report it on [GitHub](https://github.com/kubb-labs/kubb/issues) with the spec, config, and `--verbose` stack.

### KUBB_INVALID_ARGUMENT {#kubb-invalid-argument}

A flag, argument, or environment variable is missing or unusable. The command exits with code 2.

**Fix:** Pass the value the message asks for. `--help` lists the flags.

### KUBB_INVALID_DOCUMENT {#kubb-invalid-document}

The `input` has a syntax error, or no `openapi` or `swagger` version Kubb can upgrade to OpenAPI 3.1. The check runs even with validation off.

**Fix:** Fix the syntax at the reported line. Point `input` at the Swagger 2.0 or OpenAPI 3.0 to 3.2 spec itself, not an HTML page or wrapper.

### KUBB_INVALID_CONFIG {#kubb-invalid-config}

The config export is not a config or a non-empty array of them, such as `null` from a function, `output.path` is missing, or [`output.format`](/docs/5.x/reference/configuration#outputformat) or [`output.lint`](/docs/5.x/reference/configuration#outputlint) names an unknown tool.

**Fix:** Export `defineConfig({ ... })` with `output.path`. Set `output.format` and `output.lint` to `'auto'`, `false`, or a listed tool.

### KUBB_INVALID_PLUGIN_OPTIONS {#kubb-invalid-plugin-options}

A plugin's options cannot work as given:

- `group` with file output (`output.mode: 'file'`, or an `output.path` with an extension).
- `sdk.mode: 'tag'` with file output on `@kubb/plugin-fetch`, `@kubb/plugin-axios`, or `@kubb/plugin-ky`.
- A value the plugin does not accept.
- An `include`, `exclude`, or `override` entry that is not a filter object, or has an invalid `pattern` regular expression.
- A `plugins` entry that is not a plugin, such as `pluginTs` instead of `pluginTs()`.
- The same plugin twice, or a cycle in plugin `dependencies`.
- An extension without `meta.name` or `name`.
- A `@kubb/plugin-faker` `dateParser` that cannot format the adapter's `dateType: 'date'` values.

**Fix:** Change what the message names. For file output, remove `group`, use `sdk.mode: 'flat'`, or write to a directory.

### KUBB_INVALID_SERVER_VARIABLE {#kubb-invalid-server-variable}

A server variable resolves to a value outside its `enum`.

**Fix:** Set an `enum` value in the adapter's `server.variables`, or fix the spec.

### KUBB_LEGACY_INPUT {#kubb-legacy-input}

`input` is a v4 `{ path }` or `{ data }` wrapper.

**Fix:** Pass the value directly, such as `input: './petStore.yaml'`.

### KUBB_LINT_FAILED {#kubb-lint-failed}

The [`output.lint`](/docs/5.x/reference/configuration#outputlint) tool failed. Kubb still writes the files.

**Fix:** Run the linter on the output folder, and relax its rules there.

### KUBB_MISSING_DEPENDENCY {#kubb-missing-dependency}

A plugin's required `dependencies` entry is missing from the config. `kubb init` also reports it for an unchosen dependency, `kubb studio build` for a missing plugin package or `@kubb/build`, and `@kubb/plugin-ts` for a `printer.nodes` TypeScript node without `@kubb/parser-ts`.

**Fix:** Install the package the message names, and add a missing plugin to `plugins`.

### KUBB_MODULE_NOT_FOUND {#kubb-module-not-found}

A package that Kubb or an extension loads at run time is missing or broken.

**Fix:** Install the package the message names. `caused by:` shows the load error.

### KUBB_MOVED_TO_KIT {#kubb-moved-to-kit}

Code called a helper such as `defineResolver` or `addGenerator` from `@kubb/core` instead of `@kubb/kit` ([Deprecations](/docs/5.x/reference/deprecations#kubb-core)). `@kubb/kit` 5.23.1 does this, so it fails with a newer `@kubb/core`. So does `ctx.driver.getResolver(name)` for a plugin without a `setResolver` resolver.

**Fix:** Import from `kubb/kit`. Use `ctx.getResolver(name)` in a template, or `getResolver(name)` from `kubb/kit` elsewhere. For a plugin, run `pnpm update "@kubb/*"`.

### KUBB_NO_CONTEXT {#kubb-no-context}

A composable ran outside the hook it needs. The message names it.

| Composable                                                                                                | Runs only in                                                                                       |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `useKubb()`, `useConfig()`, `memo`                                                                        | A plugin hook: `setup`, `kubb:plugin:setup`, a `hooks` map entry, or a visit hook                  |
| `setOptions()`, `useOptions()`, `injectFile()`                                                            | `setup` or `kubb:plugin:setup`                                                                     |
| `kubb/kit` setup composables: `addTemplate()`, `setResolver()`, `addMacro()`, `setPrinter()`, `provide()` | `setup` or `kubb:plugin:setup` of a plugin from `kubb/kit`'s `defineExtension`, not `@kubb/core`'s |
| `file()`, `from()`                                                                                        | A generator or a printer factory                                                                   |

**Fix:** Call it inside that hook, or code it awaits, in a plugin from `kubb/kit`'s `defineExtension`.

### KUBB_PARSER_FAILED {#kubb-parser-failed}

A parser crashed while printing a file.

**Fix:** Check the parser options, then report the [crash](#crashes).

### KUBB_PATH_TRAVERSAL {#kubb-path-traversal}

A resolved path escapes `output.path`, so Kubb refuses to write it.

**Fix:** Keep `output.path`, `group.name`, and resolver `file.path` results inside it. Strip `..` and separators from spec names.

### KUBB_PLUGIN_FAILED {#kubb-plugin-failed}

A plugin threw, with the error as the cause, or called `ctx.error`. Authors can raise a stable code with [`Diagnostics.Error` or `Diagnostics.report`](/docs/5.x/reference/kit/engine#diagnostics).

**Fix:** Check the plugin options and the node at `at:`, then report the [crash](#crashes).

### KUBB_PLUGIN_NOT_FOUND {#kubb-plugin-not-found}

A required plugin is not in the config, [`getResolver`](/docs/5.x/reference/kit/resolvers) gets an unknown name, or `kubb init --plugins` gets an id the registry does not list.

**Fix:** Add the plugin to `plugins` in any order, remove the plugin needing it, or fix the name. Do not add `@kubb/plugin-oas`: the v5 adapter reads OpenAPI.

### KUBB_POST_GENERATE_FAILED {#kubb-post-generate-failed}

An [`output.postGenerate`](/docs/5.x/reference/configuration#outputpostgenerate) command exited non-zero. Kubb still writes the files.

**Fix:** Run the command from the project root to see the error.

### KUBB_REF_NOT_FOUND {#kubb-ref-not-found}

A `$ref` points at a missing definition, or an unreadable file or URL. Inside an `x-` extension it is a warning, and a refused local file reports `KUBB_ACCESS_REFUSED`. See [External `$ref` files](/docs/5.x/reference/configuration#external-refs).

**Fix:** Add the definition or file, or fix the `$ref`, then run [`kubb validate`](/docs/5.x/reference/commands/validate).

### KUBB_REGISTRY_FAILED {#kubb-registry-failed}

The registry returned no usable list.

**Fix:** Point `KUBB_REGISTRY` at a Kubb registry, or unset it.

### KUBB_RENDER_FAILED {#kubb-render-failed}

A JSX template returned bare text, a Promise from an `async` component, or a React element.

**Fix:** Keep components synchronous, set `jsxImportSource` to `kubb/jsx` (or `@kubb/renderer-jsx` without `kubb`), and wrap text in `<Code>` or `<Raw>`.

### KUBB_STUDIO_BUILD_FAILED {#kubb-studio-build-failed}

[`kubb studio build`](/docs/5.x/reference/commands/studio) could not package the output: it is too large, two files map to the same path, a path is too long, or the `dist` build failed.

**Fix:** Follow the message, such as fewer files with `include` or `exclude`.

### KUBB_STUDIO_COMMAND_REFUSED {#kubb-studio-command-refused}

The runner refused a Studio command: a missing permission, a running command, or an invalid request.

**Fix:** Grant the permission with `kubb studio permissions`, or wait.

### KUBB_STUDIO_INCOMPATIBLE {#kubb-studio-incompatible}

Studio needs a newer runner.

**Fix:** Upgrade `kubb`, or pull the latest `kubblabs/kubb-runner` image.

### KUBB_STUDIO_NOT_PAIRED {#kubb-studio-not-paired}

No runner token exists for the Studio URL, and the machine cannot pair, as in CI.

**Fix:** Run `kubb studio pair` where a browser is available. In CI, use `kubb studio build` or `KUBB_STUDIO_PAIRING_CODE`.

### KUBB_STUDIO_PROTOCOL {#kubb-studio-protocol}

Studio answered a pairing or token request without required fields.

**Fix:** Retry later, or update `@kubb/cli`.

### KUBB_STUDIO_REFUSED {#kubb-studio-refused}

Studio refused a pairing code, which works once for 5 minutes, or an expired or revoked runner token.

**Fix:** Pair again with [`kubb studio pair`](/docs/5.x/reference/commands/studio). For an MCP-paired runner, get a new code from its `kubb_pair_runner` tool.

### KUBB_STUDIO_WORKER_FAILED {#kubb-studio-worker-failed}

The [`kubb studio start`](/docs/5.x/reference/commands/studio#background-connection) worker failed to start, stop, or verify, or already runs here.

**Fix:** Read the `worker.log` path `kubb studio start` prints. Run `kubb studio stop` before `kubb studio run`. Set `KUBB_STUDIO_CONTROL_PORT` when the port is taken.

### KUBB_UNKNOWN {#kubb-unknown}

An error without a Kubb code, such as a plain `Error` from a plugin or adapter. It has no docs link.

**Fix:** Read the `--verbose` stack, or the `.kubb/` log from `--reporter file`. Check that extension's options, or report it with the `Environment:` block.

## Warnings

### KUBB_ALIAS_CYCLE {#kubb-alias-cycle}

Schemas that only `$ref` each other form a loop, so Kubb types them as `unknown`.

**Fix:** Give one schema a real definition, or remove a `$ref` in the loop.

### KUBB_DUPLICATE_DISCRIMINATOR {#kubb-duplicate-discriminator}

`oneOf` or `anyOf` members share a `discriminator` value. Zod's `z.discriminatedUnion` throws on the first parse.

**Fix:** Give each member its own value, or drop the `discriminator`.

### KUBB_DUPLICATE_OPERATION_ID {#kubb-duplicate-operation-id}

Operations share an `operationId` or generated name, such as `get-pets` and `getPets`, or `get_a-b` for `/a-b` and `/a/b`. Kubb suffixes later ones `_2`, `_3`, never reusing a declared id.

**Fix:** Give each operation its own `operationId`.

### KUBB_INFERRED_TYPE {#kubb-inferred-type}

A schema has no `type`, so Kubb reads it as a string or number from keywords such as `minLength`, `pattern`, `minimum`, or `contentMediaType`.

**Fix:** Add `type` to the schema.

### KUBB_INVALID_SPEC {#kubb-invalid-spec}

The spec fails OpenAPI schema validation, so output can be wrong. `kubb generate` checks only with the adapter's [`validate: true`](/extensions/kubb-labs/adapter-oas/options#validate), off by default.

**Fix:** Run [`kubb validate`](/docs/5.x/reference/commands/validate), which lists every problem as an error and exits with code 1, or set `validate: false`.

### KUBB_OUTPUT_PASSES_SKIPPED {#kubb-output-passes-skipped}

`output.format`, `output.lint`, or `output.postGenerate` is set, but the `storage` is not named `fs`, so Kubb skips those passes and the output manifest.

**Fix:** Run the tools after the build, or remove them. A storage writing `output.path` to disk can be named `fs`.

### KUBB_OUTSIDE_OUTPUT {#kubb-outside-output}

A plugin wrote a file outside `output.path` and `shared.path`, which `output.clean` never removes.

**Fix:** Keep the plugin's `output.path` and `group.name` paths inside `output.path`.

### KUBB_PLUGIN_WARNING {#kubb-plugin-warning}

A plugin called `ctx.warn`. Authors can add a code and location with `Diagnostics.report`.

**Fix:** Adjust the input or the plugin options.

### KUBB_SHARED_FILE_MISMATCH {#kubb-shared-file-mismatch}

Configs with the same `shared.path` generated different content for one shared file. The last write wins.

**Fix:** Give those configs the same plugin options and banner.

### KUBB_UNSUPPORTED_FORMAT {#kubb-unsupported-format}

Kubb has no type for a schema `format`, so it uses the base type. It reports each format once, with a count.

**Fix:** Use a supported format, or handle it in a parser or plugin. When a plugin handles the format, add the code to [`diagnostics.ignore`](/docs/5.x/reference/configuration#diagnostics).

## Info

### KUBB_DEPRECATED {#kubb-deprecated}

The spec uses a `deprecated` schema. Generation is unchanged.

**Fix:** Move off the deprecated definition.

### KUBB_PERFORMANCE {#kubb-performance}

A plugin's generation time, without config loading, format, lint, and post-generate, shown with `--verbose` and as [JSON](#machine-readable-output) `timings`.

**Fix:** None needed.

### KUBB_PLUGIN_INFO {#kubb-plugin-info}

A plugin called `ctx.info`, shown in the summary and JSON report. Authors can add a code with `Diagnostics.report`.

**Fix:** None needed.

### KUBB_UPDATE_AVAILABLE {#kubb-update-available}

npm has a newer Kubb. See [Update check](#update-check).

**Fix:** Run [`kubb self-update`](/docs/5.x/reference/commands/self-update), then [`kubb update`](/docs/5.x/reference/commands/update).

## Machine-readable output

`kubb generate --reporter json` prints a JSON array to stdout, one report per config. A config that does not load gives one entry with `name`, `status: "failed"`, `counts`, and `diagnostics`. An error exits with code 1, or 2 under `--check`.

| Field                                                 | Holds                                                                                                                            |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `status`, `output`                            | The config `name` or `""`, `"success"` or `"failed"`, and the output folder                                                      |
| `plugins`                                             | `{ passed, failed, total }`, with `failed` as plugin names                                                                       |
| `counts`                                              | Diagnostics by severity, without timings: `errors`, `warnings`, `infos`                                                          |
| `filesCreated`, `filesUnchanged`, `filesFromLockfile` | File counts                                                                                                                      |
| `dryRun`, `durationMs`                                | The `--dry-run` flag, and the run's duration                                                                                     |
| `versions`                                            | The Kubb version, and each installed package with a `kubb-extension.json`                                                        |
| `timings`                                             | Per-plugin durations, slowest first                                                                                              |
| `fileChanges`, `files`                                | When collected, the file and line changes, and each changed file as `{ path, status, additions, deletions }` relative to `root`  |
| `check.changed`, `check.files`                        | With [`--check`](/docs/5.x/reference/commands/generate#check-mode): whether the output is out of date, and each out-of-date file |
| `check.lockfile`                                      | With `--check`: `missing` or `disabled`, when formatted files cannot be compared                                                 |
| `diagnostics[].code`, `.severity`, `.message`         | The code, `error`, `warning`, or `info`, and the message                                                                         |
| `diagnostics[].title`, `.cause`, `.help`              | The catalog entry, and its own fix or the catalog fix                                                                            |
| `diagnostics[].location`, `.position`                 | The spec location, such as `{ kind: "schema", pointer }`, and `{ file, line, column }` in a local file when known                |
| `diagnostics[].plugin`, `.issues`                     | The reporting plugin, and a crashed extension's issue tracker                                                                    |
| `diagnostics[].causes`, `.stack`                      | Wrapped error messages, and a [crash](#crashes) stack                                                                            |
| `diagnostics[].docsUrl`                               | This page's entry. `KUBB_UNKNOWN` has none.                                                                                      |

## Update check {#update-check}

At most once every 24 hours, even when npm does not answer, Kubb checks npm for a newer version and caches the answer in `KUBB_HOME` (default `~/.kubb`).

`kubb generate` reports [`KUBB_UPDATE_AVAILABLE`](#kubb-update-available). Other commands, except `self-update`, print `Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.` to stderr, as do `kubb --version` and `kubb --help`. CI, detected from variables such as `CI` or `GITHUB_ACTIONS`, skips the check. The line stays off when stderr is not a terminal, for an AI agent, and with `--json` or `--reporter json`.
