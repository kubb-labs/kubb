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

A Kubb diagnostic names the problem, its place in the spec, and the fix. Its stable code links to its entry on this page.

::code-group

```text [Terminal]
  ✖ Could not find a definition for #/components/schemas/Owner.     KUBB_REF_NOT_FOUND
    at   petStore.yaml:336:17
    fix  Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
    ↳ Learn more  kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found
```

```text [Plain]
✗ kubb generate failed · 1 error · 202ms
output: ./src/gen

error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Owner.
  at: petStore.yaml:336:17 (#/components/schemas/Owner)
  why: A `$ref` could not be resolved in the source document.
  fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
  docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found

next: fix the errors above, then run `kubb generate` again
```

::

An interactive terminal gets the Terminal format. CI, a pipe, or an AI agent gets the Plain format, the [plain output](/docs/5.x/reference/commands/generate#plain-output). In the Plain format, a problem a plugin reported names that plugin in brackets after the code.

| Severity | Effect                                            |
| -------- | ------------------------------------------------- |
| Error    | Fails the run. `kubb generate` exits with code 1. |
| Warning  | Reported. The run continues.                      |
| Info     | Advisory. Never fails the run.                    |

To hide a warning or info code, list it in [`diagnostics.ignore`](/docs/5.x/reference/configuration#diagnostics). Errors cannot be hidden.

[Diagnostic details](#diagnostic-details) covers rarer cases per code.

## Crashes {#crashes}

`KUBB_ADAPTER_FAILED`, `KUBB_PARSER_FAILED`, `KUBB_PLUGIN_FAILED`, `KUBB_INTERNAL_ERROR`, and `KUBB_UNKNOWN` mark a crash. The plain format, `--verbose`, and `--reporter json` show its stack.

Report it with the stack and a spec fragment that reproduces it. Kubb prints a `report:` link when the extension sets [`meta.issues`](/docs/5.x/reference/kit/extensions#meta).

## Errors

### KUBB_ACCESS_REFUSED {#kubb-access-refused}

The run's `security` rules refuse a local file or a host. Most often a `$ref` points at it, but a URL or git `input` and the CLI's own requests report it too. Secret files, such as `.env` or a key, are always refused. A file outside the project or a non-public host is refused unless `security` allows it.

**Fix:** Move the file inside the project, inline the schema, or serve it from a public URL. When the message says a folder or host is not allowed, add it to `read.allow` or `net.allow` in [`security`](/docs/5.x/reference/security). A deny rule cannot be lifted this way.

### KUBB_ADAPTER_FAILED {#kubb-adapter-failed}

The adapter crashed while parsing the input.

**Fix:** Check the input and adapter options, or report the [crash](#crashes).

### KUBB_ADAPTER_REQUIRED {#kubb-adapter-required}

`@kubb/plugin-redoc` runs without the OpenAPI adapter, or `kubb validate` loads a config entry with no adapter.

**Fix:** Set `adapter: adapterOas()` in `kubb.config.ts`.

### KUBB_BARREL_DUPLICATE_EXPORT {#kubb-barrel-duplicate-export}

Two files in one barrel folder export the same name.

**Fix:** Rename one declaration, change the [resolver](/docs/5.x/reference/plugin-options#resolver), or split the output folders.

### KUBB_CLEAN_ROOT {#kubb-clean-root}

`output.path` or `shared.path` is the project root or a parent of it, so `output.clean` would delete the project source.

**Fix:** Point the path at a generated folder such as `./src/gen`, or turn off `output.clean`.

### KUBB_CONFIG_EDIT_FAILED {#kubb-config-edit-failed}

Kubb could not safely edit the config file, such as to add, remove, or turn off a plugin.

**Fix:** Edit it by hand. The message names the edit and why Kubb refused it.

### KUBB_CONFIG_FAILED {#kubb-config-failed}

The config file threw while loading, or exports no configuration.

**Fix:** Fix the error under `caused by:`, and export a config or a list of configs.

### KUBB_CONFIG_NOT_FOUND {#kubb-config-not-found}

No `--config` was passed, and Kubb found no `kubb.config.*` or `.kubbrc.*` file in the folder, its `.config/` or `configs/` subfolder, or a parent.

**Fix:** Run [`kubb init`](/docs/5.x/reference/commands/init), or pass the path with `--config`.

### KUBB_FORMAT_FAILED {#kubb-format-failed}

The [`output.format`](/docs/5.x/reference/configuration#outputformat) tool failed. Kubb still writes the files.

**Fix:** Check the formatter's install and config, then run it on the output folder to see the error.

### KUBB_GIT_INPUT_FAILED {#kubb-git-input-failed}

A [git `input`](/docs/5.x/reference/configuration#input) is malformed, or `git` could not fetch it.

**Fix:** Use `git+<repo>#<ref>:<path>`, and run `git fetch --depth 1 <repo> <ref>` to see the git error.

### KUBB_INCOMPATIBLE_DEPENDENCY {#kubb-incompatible-dependency}

A configured plugin's `meta.version` is outside the `version` range in another plugin's `dependencies`.

**Fix:** Install a version of either plugin that fits the range.

### KUBB_INCOMPATIBLE_EXTENSION {#kubb-incompatible-extension}

An extension's `meta.compatibility.kubb` or `.node` range excludes the running version.

**Fix:** Upgrade Kubb or Node.js into the range, or install an extension version that supports the running ones.

### KUBB_INLINE_FAILED {#kubb-inline-failed}

Kubb cannot inline a name imported from an all-inline file, so it skips that file.

**Fix:** Add an inline definition, register a parser with inline support, or stop marking the source as inline.

### KUBB_INPUT_NOT_FOUND {#kubb-input-not-found}

Kubb cannot read the `input` file or the `kubb generate <path>` path.

**Fix:** Check that the file exists and is readable. A relative path resolves against [`root`](/docs/5.x/reference/configuration#root).

### KUBB_INPUT_REQUEST_FAILED {#kubb-input-request-failed}

A URL `input` or `$ref` answers with a 4xx or 5xx status.

**Fix:** Open the URL to see the answer. Kubb sends no credentials, so for a 401 or 403, use a local copy.

### KUBB_INPUT_REQUIRED {#kubb-input-required}

An adapter is set, but `input` is empty.

**Fix:** Set [`input`](/docs/5.x/reference/configuration#input).

### KUBB_INPUT_UNREACHABLE {#kubb-input-unreachable}

A URL `input`, a `$ref` URL, or the registry never answered.

**Fix:** Check that the host is up and reachable from this machine, through any VPN or proxy.

### KUBB_INSECURE_URL {#kubb-insecure-url}

A URL that gets credentials or installs packages uses plain `http://` on another machine, or is an IP address where Kubb needs a hostname.

**Fix:** Use `https://`. Plain `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`.

### KUBB_INTERNAL_ERROR {#kubb-internal-error}

A bug in Kubb.

**Fix:** Rerun with `--verbose` or `--reporter json` for the stack, then report it on [GitHub](https://github.com/kubb-labs/kubb/issues) with the spec and config.

### KUBB_INVALID_ARGUMENT {#kubb-invalid-argument}

A flag, argument, or environment variable is missing or has a value the command cannot use. The command exits with code 2.

**Fix:** Pass the value the message asks for. `--help` lists the flags.

### KUBB_INVALID_DOCUMENT {#kubb-invalid-document}

The `input` has a syntax error, no `openapi` or `swagger` version, or a version Kubb cannot upgrade to OpenAPI 3.1.

**Fix:** Fix the syntax at the reported line, and point `input` at a Swagger 2.0 or OpenAPI 3.0 to 3.2 spec.

### KUBB_INVALID_CONFIG {#kubb-invalid-config}

Kubb stops before generating when:

- The config file does not export a config object or a non-empty array of them, such as `null` from a config function. The message names the file.
- The config has no `output.path`.
- [`output.format`](/docs/5.x/reference/configuration#outputformat) or [`output.lint`](/docs/5.x/reference/configuration#outputlint) names an unknown tool, such as `'prettierr'`.

**Fix:** Export `defineConfig({ ... })`, or a function that returns one. Set `output.path`, and set `output.format` and `output.lint` to `'auto'`, `false`, or a tool the message lists.

### KUBB_INVALID_PLUGIN_OPTIONS {#kubb-invalid-plugin-options}

A plugin's options cannot work as given, such as `group` or `sdk.mode: 'tag'` with file output.

**Fix:** Change what the message names. See [Invalid plugin options](#invalid-plugin-options).

### KUBB_INVALID_SERVER_VARIABLE {#kubb-invalid-server-variable}

A server variable resolves to a value outside its `enum`.

**Fix:** Pick an `enum` value in the adapter's `server.variables`, or fix the spec's `default` or `enum`.

### KUBB_LEGACY_INPUT {#kubb-legacy-input}

`input` is a v4 `{ path }` or `{ data }` wrapper.

**Fix:** Pass the value directly, such as `input: './petStore.yaml'` or `input: spec`.

### KUBB_LINT_FAILED {#kubb-lint-failed}

The [`output.lint`](/docs/5.x/reference/configuration#outputlint) tool failed. Kubb still writes the files.

**Fix:** Run the linter on the output folder, and relax its rules for generated files.

### KUBB_MISSING_DEPENDENCY {#kubb-missing-dependency}

A plugin lists another in `dependencies` without `optional: true`, and the config lacks it.

**Fix:** Install that plugin and add it to `plugins`.

### KUBB_MODULE_NOT_FOUND {#kubb-module-not-found}

A package that Kubb or an extension loads at run time is missing, or its installed version does not work.

**Fix:** Install the package the message names. `caused by:` shows the load error.

### KUBB_MOVED_TO_KIT {#kubb-moved-to-kit}

Code called a resolver, generator, or macro helper, such as `defineResolver` or `addGenerator`, from `@kubb/core`. These moved to `@kubb/kit`, as [Deprecations](/docs/5.x/reference/deprecations#kubb-core) lists. `@kubb/kit` 5.23.1 still imports them from core, so it reports this error next to a newer `@kubb/core`. The deprecated `ctx.driver.getResolver(name)` also reports it for a plugin without a `setResolver` resolver.

**Fix:** Import the helper from `kubb/kit`. Replace `ctx.driver.getResolver(name)` with `ctx.getResolver(name)` in a template, or with `getResolver(name)` from `kubb/kit` in other hooks. If a plugin triggers it, run `pnpm update "@kubb/*"` to put every @kubb package on one version.

### KUBB_NO_CONTEXT {#kubb-no-context}

A `kubb/kit` composable such as `useKubb()` ran outside a plugin hook: `setup`, `kubb:plugin:setup`, a hook in the plugin's `hooks` map, or a visit hook. `setOptions()`, `useOptions()`, `injectFile()`, and the `kubb/kit` setup composables, such as `addTemplate()`, `setResolver()`, `addMacro()`, `setPrinter()`, and `provide()`, report it in any hook but `setup` and `kubb:plugin:setup`. The `kubb/kit` setup composables also report it for a plugin defined with `defineExtension` from `@kubb/core`. `file()` and `from()` report it outside a generator or a printer factory.

**Fix:** Call it inside the hook the message names, or in code that hook awaits. Define the plugin with `defineExtension` from `kubb/kit`.

### KUBB_PARSER_FAILED {#kubb-parser-failed}

A parser crashed while printing a generated file.

**Fix:** Check the parser options, then report the [crash](#crashes).

### KUBB_PATH_TRAVERSAL {#kubb-path-traversal}

A resolved path escapes `output.path`, so Kubb refuses to write it.

**Fix:** Keep `output.path`, `group.name`, and resolver `file.path` results inside the output folder. Strip `..` and separators from spec names.

### KUBB_PLUGIN_FAILED {#kubb-plugin-failed}

A plugin threw, or reported an error through `ctx.error`.

**Fix:** Check the plugin options and the node at `at:`, then report the [crash](#crashes).

### KUBB_PLUGIN_NOT_FOUND {#kubb-plugin-not-found}

A plugin requires another that is not in the config, or [`getResolver`](/docs/5.x/reference/kit/resolvers) gets a name that is neither a configured plugin nor provided.

**Fix:** Add it to `plugins` in any order, or remove the plugin that needs it. For `getResolver`, fix the name. Do not add `@kubb/plugin-oas`, because in v5 the adapter reads OpenAPI.

### KUBB_POST_GENERATE_FAILED {#kubb-post-generate-failed}

An [`output.postGenerate`](/docs/5.x/reference/configuration#outputpostgenerate) command exited non-zero. Kubb still writes the files.

**Fix:** Run the command from the project root to see the error.

### KUBB_REF_NOT_FOUND {#kubb-ref-not-found}

A `$ref` points at a missing definition, or a file or URL Kubb cannot read.

**Fix:** Add the definition or file, or fix the `$ref`, then run [`kubb validate`](/docs/5.x/reference/commands/validate).

### KUBB_REGISTRY_FAILED {#kubb-registry-failed}

The extension registry returned no usable list of extensions.

**Fix:** Point `KUBB_REGISTRY` at a Kubb registry, or unset it.

### KUBB_RENDER_FAILED {#kubb-render-failed}

A JSX template returned something the renderer cannot use: text outside `<Code>` or `<Raw>`, a Promise from an `async` component, or a React element.

**Fix:** Keep components synchronous, set `jsxImportSource` to `kubb/jsx` (or `@kubb/renderer-jsx` without the `kubb` package), and wrap text in `<Code>` or `<Raw>`.

### KUBB_STUDIO_BUILD_FAILED {#kubb-studio-build-failed}

[`kubb studio build`](/docs/5.x/reference/commands/studio) could not package the output: it is over the size limit, two files share a path, a path is too long, the `dist` build failed, the `--publish` command failed, or the installed `@kubb/build` is older than the CLI.

**Fix:** Follow the fix in the message, such as generating fewer files with `include` or `exclude`.

### KUBB_STUDIO_COMMAND_REFUSED {#kubb-studio-command-refused}

The runner refused a command from Kubb Studio: a permission is missing, another command is running, or the request is invalid.

**Fix:** Grant the permission with `kubb studio permissions`, or wait for the running command.

### KUBB_STUDIO_INCOMPATIBLE {#kubb-studio-incompatible}

Kubb Studio needs a newer runner than this Kubb version.

**Fix:** Upgrade `kubb` in the project, or pull the latest `kubblabs/kubb-runner` image.

### KUBB_STUDIO_NOT_PAIRED {#kubb-studio-not-paired}

This machine has no runner token for the Studio URL and cannot pair here, as in CI.

**Fix:** Run `kubb studio pair` on a machine with a browser. In CI, use `kubb studio build` or `KUBB_STUDIO_PAIRING_CODE`.

### KUBB_STUDIO_PROTOCOL {#kubb-studio-protocol}

Kubb Studio answered a pairing or token request without the fields the runner needs.

**Fix:** Try again later. If it keeps failing, update `@kubb/cli`.

### KUBB_STUDIO_REFUSED {#kubb-studio-refused}

Kubb Studio refused a pairing code or a runner token. A code works once, for 5 minutes. A token stops working once it expires or is revoked.

**Fix:** For a runner an MCP client paired, get a new code from its `kubb_pair_runner` tool. For any other runner, pair again with [`kubb studio pair`](/docs/5.x/reference/commands/studio).

### KUBB_STUDIO_WORKER_FAILED {#kubb-studio-worker-failed}

The [`kubb studio start`](/docs/5.x/reference/commands/studio#background-connection) worker could not start, stop, or be verified, or it already runs for this project.

**Fix:** Read `worker.log`, whose path `kubb studio start` prints. Run `kubb studio stop` before `kubb studio run`. Set `KUBB_STUDIO_CONTROL_PORT` when another program holds the port.

### KUBB_UNKNOWN {#kubb-unknown}

An error without a Kubb code, such as one a plugin or adapter throws as a plain `Error`.

**Fix:** Read the message and the `--verbose` stack. Check the options of the plugin or adapter that threw it, or report it with the `Environment:` block.

## Warnings

### KUBB_ALIAS_CYCLE {#kubb-alias-cycle}

Schemas that only `$ref` each other form a loop, so Kubb types them as `unknown`.

**Fix:** Give one schema a real definition, or remove the `$ref` that closes the loop.

### KUBB_DUPLICATE_DISCRIMINATOR {#kubb-duplicate-discriminator}

`oneOf` or `anyOf` members share a `discriminator` value, so it cannot pick a member.

**Fix:** Give each member its own value, or drop the `discriminator` to match by shape.

### KUBB_DUPLICATE_OPERATION_ID {#kubb-duplicate-operation-id}

Two operations share an `operationId`, so Kubb adds a `_2`, `_3`, … suffix to each later one. Generated ids collide too: `/a-b` and `/a/b` both get `get_a-b`. Ids that give the same generated name, such as `get-pets` and `getPets`, also count as the same. A suffix never takes an id another operation declares.

**Fix:** Give each operation its own `operationId`.

### KUBB_INVALID_SPEC {#kubb-invalid-spec}

The spec fails OpenAPI schema validation, so the output can be incomplete or wrong. `kubb generate` reports it only when the adapter has [`validate: true`](/extensions/kubb-labs/adapter-oas/options#validate).

**Fix:** Run [`kubb validate`](/docs/5.x/reference/commands/validate) to list every problem, or set [`validate: false`](/extensions/kubb-labs/adapter-oas/options#validate) on the adapter to skip the check.

### KUBB_OUTPUT_PASSES_SKIPPED {#kubb-output-passes-skipped}

`output.format`, `output.lint`, or `output.postGenerate` is set, but the `storage` is not named `fs`, so Kubb cannot tell that the files are on disk. It skips those passes and the output manifest.

**Fix:** Run the tools yourself after the build, or remove the options. A custom storage that writes `output.path` to disk can use the name `fs`.

### KUBB_OUTSIDE_OUTPUT {#kubb-outside-output}

A plugin wrote a file outside `output.path` and `shared.path`. Kubb writes it, but `output.clean` never removes it.

**Fix:** Keep every path the plugin's `output.path` and `group.name` produce inside `output.path`.

### KUBB_PLUGIN_WARNING {#kubb-plugin-warning}

A plugin reported a non-fatal problem through `ctx.warn`.

**Fix:** Read the message and adjust the input or the plugin options.

### KUBB_SHARED_FILE_MISMATCH {#kubb-shared-file-mismatch}

Configs that use the same `shared.path` generated different content for one shared file, so the last config to write it wins.

**Fix:** Give those configs the same plugin options and banner.

### KUBB_UNSUPPORTED_FORMAT {#kubb-unsupported-format}

Kubb has no type for a schema's `format`, so it uses the base type.

**Fix:** Use a supported format, drop it, or handle it in a custom parser or plugin. When a plugin already handles the format, add the code to [`diagnostics.ignore`](/docs/5.x/reference/configuration#diagnostics).

## Info

### KUBB_DEPRECATED {#kubb-deprecated}

The spec uses a schema marked `deprecated`. Generation is unchanged.

**Fix:** Move off the deprecated definition.

### KUBB_PERFORMANCE {#kubb-performance}

One plugin's generation time, shown with `--verbose` and as `timings` in the [JSON report](#machine-readable-output).

**Fix:** None needed.

### KUBB_PLUGIN_INFO {#kubb-plugin-info}

A plugin reported a message through `ctx.info`. The summary and the JSON report show it.

**Fix:** None needed.

### KUBB_UPDATE_AVAILABLE {#kubb-update-available}

npm has a newer Kubb than the one running. See [Update check](#update-check).

**Fix:** Run [`kubb self-update`](/docs/5.x/reference/commands/self-update), then [`kubb update`](/docs/5.x/reference/commands/update) for the extensions.

## Machine-readable output

`kubb generate --reporter json` prints a JSON array to stdout with one report per config, even for a single config. When the config does not load, the array holds one entry with `name`, `status: "failed"`, `counts`, and `diagnostics`.

::code-collapse{name="JSON report example"}

```json [Report]
[
  {
    "name": "",
    "status": "failed",
    "plugins": { "passed": 2, "failed": ["plugin-zod"], "total": 3 },
    "counts": { "errors": 1, "warnings": 0, "infos": 0 },
    "filesCreated": 0,
    "filesUnchanged": 0,
    "filesFromLockfile": 0,
    "dryRun": false,
    "durationMs": 312,
    "output": "/project/src/gen",
    "versions": { "kubb": "5.31.0", "packages": { "@kubb/plugin-ts": "5.31.0", "@kubb/plugin-zod": "5.31.0" } },
    "timings": [{ "plugin": "plugin-ts", "durationMs": 84 }],
    "diagnostics": [
      {
        "code": "KUBB_REF_NOT_FOUND",
        "severity": "error",
        "message": "Could not find a definition for #/components/schemas/Pet.",
        "title": "Reference not found",
        "cause": "A `$ref` could not be resolved in the source document.",
        "location": { "kind": "schema", "pointer": "#/components/schemas/Pet" },
        "help": "Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.",
        "plugin": "plugin-zod",
        "docsUrl": "https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found"
      }
    ]
  }
]
```

::

| Field                             | Holds                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`                            | The config `name`, or `""`                                                                                                                                                           |
| `counts`                          | Diagnostics by severity, without timings                                                                                                                                             |
| `versions`                        | The Kubb version, and the installed version of each package that ships a `kubb-extension.json`. Kubb Studio returns the same list for a run.                                         |
| `timings`                         | Per-plugin durations, slowest first                                                                                                                                                  |
| `fileChanges`                     | File and line changes, when collected                                                                                                                                                |
| `files`                           | When collected, each added, modified, or deleted file as `{ path, status, additions, deletions }`, sorted by path, with `path` relative to `root`. With `--check`, see `check.files` |
| `check.changed`                   | With [`--check`](/docs/5.x/reference/commands/generate#check-mode): `true` when the output on disk is out of date                                                                    |
| `check.files`                     | With `--check`: each out-of-date file in the `files` shape. `status` is `added`, `modified`, or `deleted`.                                                                           |
| `check.lockfile`                  | With `--check`: why formatted files cannot be compared, `missing` or `disabled` by `--no-lockfile`                                                                                   |
| `diagnostics[].title`, `.cause`   | The code's catalog entry                                                                                                                                                             |
| `diagnostics[].position`          | `{ file, line, column }` of the problem in a local spec file, when the adapter can place it                                                                                          |
| `diagnostics[].help`              | Its own fix, or the catalog fix                                                                                                                                                      |
| `diagnostics[].plugin`, `.issues` | The reporting plugin, and a crashed extension's issue tracker                                                                                                                        |
| `diagnostics[].causes`, `.stack`  | Wrapped error messages, and a [crash](#crashes) stack                                                                                                                                |
| `diagnostics[].docsUrl`           | This page's entry. `KUBB_UNKNOWN` has none.                                                                                                                                          |

Any error still exits with code 1, or with code 2 under `--check`. See [`--reporter`](/docs/5.x/reference/commands/generate#reporters) for other reporters.

## Less common cases {#less-common-cases}

### Update check {#update-check}

At most once every 24 hours, Kubb checks npm for a newer version. `kubb generate` reports [`KUBB_UPDATE_AVAILABLE`](#kubb-update-available) when it finds one. Every command except `generate` and `self-update`, plus `kubb --version` and `kubb --help`, prints `Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.` to stderr. Kubb keeps the answer in `KUBB_HOME` (default `~/.kubb`), so the notice also shows on runs that make no request.

CI skips the check, detected from variables such as `CI` or `GITHUB_ACTIONS`. The stderr line also stays off when stderr is not a terminal, when an AI coding agent runs Kubb, and with `--json` or `--reporter json`. When npm does not answer, Kubb waits until the next interval before it asks again.

### Diagnostic details {#diagnostic-details}

| Code                                                                                   | Detail                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`KUBB_ADAPTER_FAILED`](#kubb-adapter-failed)                                          | Errors the adapter reports on purpose, such as `KUBB_REF_NOT_FOUND`, keep their own code.                                                                                                                                                                                                                   |
| [`KUBB_ADAPTER_REQUIRED`](#kubb-adapter-required)                                      | `defineConfig` adds the OpenAPI adapter when `adapter` is left out, so this happens only with a custom adapter, a config without `defineConfig`, or `createKubb` from `@kubb/core`.                                                                                                                         |
| [`KUBB_BARREL_DUPLICATE_EXPORT`](#kubb-barrel-duplicate-export)                        | The barrel keeps the first export and drops the rest, so the code still parses, but the run fails. A type and a value may share a name.                                                                                                                                                                     |
| [`KUBB_DUPLICATE_DISCRIMINATOR`](#kubb-duplicate-discriminator)                        | Zod's `z.discriminatedUnion` throws on the first parse of such a union.                                                                                                                                                                                                                                     |
| [`KUBB_GIT_INPUT_FAILED`](#kubb-git-input-failed)                                      | `git` is missing, the repository or ref does not exist, or the credentials were refused. For a private repository, set up a credential helper or SSH key.                                                                                                                                                   |
| [`KUBB_INCOMPATIBLE_EXTENSION`](#kubb-incompatible-extension)                          | Kubb checks at run time and in `kubb add`.                                                                                                                                                                                                                                                                  |
| [`KUBB_INLINE_FAILED`](#kubb-inline-failed)                                            | The imported name has no inline definition, refers to itself, or has no parser that supports inlining. One diagnostic lists every case.                                                                                                                                                                     |
| [`KUBB_INPUT_NOT_FOUND`](#kubb-input-not-found)                                        | A URL reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE` instead.                                                                                                                                                                                                                              |
| [`KUBB_INPUT_REQUEST_FAILED`](#kubb-input-request-failed)                              | A 404 means a wrong path, and a 5xx a failing server. The extension commands also report it for an invalid registry index, and the Studio commands for a failed request to Kubb Studio.                                                                                                                     |
| [`KUBB_INPUT_UNREACHABLE`](#kubb-input-unreachable)                                    | The message names the cause: a refused connection, an unknown host, an expired certificate, or a timeout. For a local server, check the port.                                                                                                                                                               |
| [`KUBB_INVALID_DOCUMENT`](#kubb-invalid-document)                                      | The check runs even with validation off. A passed `input` must be the spec itself, not an HTML page or a wrapper object.                                                                                                                                                                                    |
| [`KUBB_INVALID_SPEC`](#kubb-invalid-spec)                                              | [`kubb validate`](/docs/5.x/reference/commands/validate) lists every problem as an error and exits with code 1. The adapter's [`validate`](/extensions/kubb-labs/adapter-oas/options#validate) option defaults to `false`.                                                                                  |
| [`KUBB_MISSING_DEPENDENCY`](#kubb-missing-dependency)                                  | `kubb init` also reports it when a chosen plugin needs one that is not chosen. `kubb studio build` reports it when a configured plugin's package or `@kubb/build` is not installed. `@kubb/plugin-ts` reports it when a `printer.nodes` handler returns a TypeScript node and `@kubb/parser-ts` is missing. |
| [`KUBB_NO_CONTEXT`](#kubb-no-context)                                                  | The message names the composable.                                                                                                                                                                                                                                                                           |
| [`KUBB_PERFORMANCE`](#kubb-performance)                                                | Never printed as a problem. The time leaves out config loading, format, lint, and post-generate.                                                                                                                                                                                                            |
| [`KUBB_PLUGIN_FAILED`](#kubb-plugin-failed)                                            | The diagnostic names the plugin and keeps the thrown error as its cause. Plugin authors can raise a stable code with [`Diagnostics.Error` or `Diagnostics.report`](/docs/5.x/reference/kit/engine#diagnostics).                                                                                             |
| [`KUBB_PLUGIN_NOT_FOUND`](#kubb-plugin-not-found)                                      | `kubb init --plugins` also reports it for an id the registry does not list.                                                                                                                                                                                                                                 |
| [`KUBB_PLUGIN_WARNING`](#kubb-plugin-warning), [`KUBB_PLUGIN_INFO`](#kubb-plugin-info) | Plugin authors can add a stable code and a location with `Diagnostics.report`.                                                                                                                                                                                                                              |
| [`KUBB_REF_NOT_FOUND`](#kubb-ref-not-found)                                            | Inside an `x-` vendor extension it is only a warning. A local `$ref` file that Kubb refuses, such as any from a URL input, reports `KUBB_ACCESS_REFUSED` instead. See [External `$ref` files](/docs/5.x/reference/configuration#external-refs).                                                             |
| [`KUBB_UNKNOWN`](#kubb-unknown)                                                        | The terminal shows no docs link for it. `--reporter file` writes a log with the stack in `.kubb/`.                                                                                                                                                                                                          |
| [`KUBB_UNSUPPORTED_FORMAT`](#kubb-unsupported-format)                                  | Kubb reports each format once, with a count, at the first schema that uses it.                                                                                                                                                                                                                              |

#### Invalid plugin options {#invalid-plugin-options}

[`KUBB_INVALID_PLUGIN_OPTIONS`](#kubb-invalid-plugin-options) names one of these cases:

- `group` with file output: `output.mode: 'file'`, or an `output.path` with an extension.
- `sdk.mode: 'tag'` with file output on `@kubb/plugin-fetch`, `@kubb/plugin-axios`, or `@kubb/plugin-ky`.
- An option value the plugin does not accept.
- An `include`, `exclude`, or `override` entry that is not a filter object, or whose `pattern` is not a valid regular expression.
- A `plugins` entry that is not a plugin, such as `pluginTs` instead of `pluginTs()`.
- The same plugin twice, or a cycle in plugin `dependencies`.
- An extension without `meta.name` or `name`.
- A `@kubb/plugin-faker` `dateParser` that cannot format the adapter's `dateType: 'date'` values.

For file output, remove `group`, use `sdk.mode: 'flat'`, or write to a directory. A single file has nothing to group or split.
