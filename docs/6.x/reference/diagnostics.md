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

A Kubb diagnostic names the problem, its place in the spec, the fix, and a stable code that links to its entry here. The [plain output](/docs/6.x/reference/commands/generate#plain-output) also names the plugin that reports it, in brackets.

| Severity | Effect                                               |
| -------- | ---------------------------------------------------- |
| Error    | Fails the run, and `kubb generate` exits with code 1 |
| Warning  | The run continues                                    |
| Info     | Advisory, never fails the run                        |

To hide a warning or info code, list it in [`diagnostics.ignore`](/docs/6.x/reference/configuration#diagnostics). Errors cannot be hidden.

## Crashes {#crashes}

`KUBB_ADAPTER_FAILED`, `KUBB_PLUGIN_FAILED`, `KUBB_INTERNAL_ERROR`, and `KUBB_UNKNOWN` mark a crash. Report it with the stack, from the plain output or `--verbose`, and a reproducing spec fragment. An extension with [`meta.issues`](/docs/6.x/reference/kit/extensions#meta) gets a `report:` link.

## Errors

### KUBB_ACCESS_REFUSED {#kubb-access-refused}

A `$ref` names a local file this `input` may not read. A spec at a URL reads no local file, and a spec in a git repository reads only the files of that repository.

**Fix:** Inline the schema, or serve it from a URL. For a git `input`, you can also add the file to the repository. [Security](/docs/6.x/reference/security) lists what a `$ref` may read.

### KUBB_ADAPTER_FAILED {#kubb-adapter-failed}

The adapter crashed while parsing the input. Errors it reports on purpose keep their own code.

**Fix:** Check the input and adapter options, or report the [crash](#crashes).

### KUBB_ADAPTER_REQUIRED {#kubb-adapter-required}

`@kubb/plugin-redoc` runs without the OpenAPI adapter, or `kubb validate` reads an entry with no adapter. This happens only with a custom adapter, a config without `defineConfig`, or `createKubb` from `@kubb/core`.

**Fix:** Set `adapter: adapterOas()`.

### KUBB_BARREL_DUPLICATE_EXPORT {#kubb-barrel-duplicate-export}

Two files in one barrel folder export the same name, and the run fails. A type in one file and a value in the other also collide.

**Fix:** Rename one, change the [resolver](/docs/6.x/reference/plugin-options#resolver), or split the output folders.

### KUBB_CLEAN_ROOT {#kubb-clean-root}

`output.path` or `shared.path` is the project root or a parent of it, so `output.clean` would delete the source.

**Fix:** Point the path at a generated folder such as `./src/gen`, or turn off `output.clean`.

### KUBB_CONFIG_EDIT_FAILED {#kubb-config-edit-failed}

`kubb init` could not add a chosen plugin to the new config.

**Fix:** Run [`kubb init`](/docs/6.x/reference/commands/init) without that plugin, then add it with [`kubb add`](/docs/6.x/reference/commands/add).

### KUBB_CONFIG_FAILED {#kubb-config-failed}

The config file threw while loading, or the `--config` path does not exist. A config without a default export reports `KUBB_INVALID_CONFIG`.

**Fix:** Fix the error under `caused by:`, or correct the `--config` path.

### KUBB_CONFIG_NOT_FOUND {#kubb-config-not-found}

Without `--config`, Kubb found no `kubb.config.*` or `.kubbrc.*` in the folder, its `.config/` or `configs/` subfolder, or a parent.

**Fix:** Run [`kubb init`](/docs/6.x/reference/commands/init), or pass `--config`.

### KUBB_FORMAT_FAILED {#kubb-format-failed}

The [`output.format`](/docs/6.x/reference/configuration#outputformat) tool failed. Kubb still writes the files.

**Fix:** Run the formatter on the output folder to see the error.

### KUBB_GIT_INPUT_FAILED {#kubb-git-input-failed}

A [git `input`](/docs/6.x/reference/configuration#input) is malformed, or `git` cannot fetch it:

- `git` is missing.
- The repository or the ref does not exist.
- The credentials were refused.
- Kubb cannot create a temporary folder for the checkout.

**Fix:** Use `git+<repo>#<ref>:<path>`. Run `git fetch --depth 1 <repo> <ref>` to see the error. A private repository needs a credential helper or SSH key. If Kubb cannot create the temporary folder, check that the folder in the message exists and is writable.

### KUBB_INCOMPATIBLE_DEPENDENCY {#kubb-incompatible-dependency}

A plugin's `meta.version` is outside the `version` range in another plugin's `dependencies`.

**Fix:** Install a version of either plugin that fits the range.

### KUBB_INCOMPATIBLE_EXTENSION {#kubb-incompatible-extension}

An extension does not work with this setup:

- Its `meta.compatibility.kubb` or `.node` range excludes the running version. Kubb checks it at run time, in `kubb add`, and in `kubb init --plugins`.
- Its package does not export the factory that Kubb Studio needs to change its options.

**Fix:** Upgrade Kubb or Node.js, or install a compatible extension version.

### KUBB_INLINE_FAILED {#kubb-inline-failed}

A file imports a name from an all-inline file, which Kubb never writes, and Kubb cannot inline that name. One diagnostic lists every case:

- The name has no inline definition, or more than one.
- The definition refers to itself.
- The importing file is not `.ts`, `.js`, `.tsx`, or `.jsx`.

**Fix:** Add an inline definition, generate the importing file as `.ts` or `.tsx`, or stop marking the source as inline.

### KUBB_INPUT_NOT_FOUND {#kubb-input-not-found}

Kubb cannot read the `input` file or the `kubb generate <path>` path, or it is a folder. A URL reports `KUBB_INPUT_REQUEST_FAILED` or `KUBB_INPUT_UNREACHABLE` instead.

**Fix:** Check the file is readable. For a folder, point `input` at the spec inside it. A relative path resolves against [`root`](/docs/6.x/reference/configuration#root).

### KUBB_INPUT_REQUEST_FAILED {#kubb-input-request-failed}

A URL `input` answers 4xx or 5xx. A `$ref` URL that fails reports [`KUBB_REF_NOT_FOUND`](#kubb-ref-not-found) instead. Commands also report this code:

- Extension commands, for an invalid registry index.
- Studio commands, for an error answer from Studio or a token refresh that times out. A `kubb studio push` that gets no answer reports [`KUBB_UNKNOWN`](#kubb-unknown).

**Fix:** Open the URL. Kubb sends no credentials, so for 401 or 403, use a local copy.

### KUBB_INPUT_REQUIRED {#kubb-input-required}

An adapter is set, but `input` is empty.

**Fix:** Set [`input`](/docs/6.x/reference/configuration#input).

### KUBB_INPUT_UNREACHABLE {#kubb-input-unreachable}

A URL `input` or the registry never answered. The message names the cause, such as an unknown host, expired certificate, or timeout.

**Fix:** Check the host is reachable through any VPN or proxy, or the local server's port.

### KUBB_INSECURE_URL {#kubb-insecure-url}

A URL that gets credentials uses `http://` to another machine, or an IP address instead of a hostname.

**Fix:** Use `https://`. `http://` works only for `localhost`, `127.0.0.1`, or `[::1]`.

### KUBB_INTERNAL_ERROR {#kubb-internal-error}

A bug in Kubb.

**Fix:** Report it on [GitHub](https://github.com/kubb-labs/kubb/issues) with the spec, config, and `--verbose` stack.

### KUBB_INVALID_ARGUMENT {#kubb-invalid-argument}

A flag, argument, or environment variable is missing or unusable. The command exits with code 2.

**Fix:** Pass the value the message asks for. `--help` lists the flags.

### KUBB_INVALID_DOCUMENT {#kubb-invalid-document}

The `input` has a syntax error, or the adapter cannot read it. The check runs even with validation off.

`adapterOas` needs an `openapi` or `swagger` field, and a document it can upgrade to OpenAPI 3.1.

**Fix:** Fix the syntax at the reported line. Point `input` at the spec itself, not an HTML page or wrapper. `adapterOas` reads Swagger 2.0 and OpenAPI 3.0 to 3.2. For another spec, set its `adapter`.

### KUBB_INVALID_CONFIG {#kubb-invalid-config}

The config export, or one of its options, is not valid:

- The export is not a config or a non-empty array of them, such as `null` from a function.
- `output.path` is missing.
- [`output.format`](/docs/6.x/reference/configuration#outputformat) or [`output.lint`](/docs/6.x/reference/configuration#outputlint) names an unknown tool.
- The config sets `parsers`, `storage`, or `security`, which [v6 removed](/docs/6.x/migrate/from-v5).

**Fix:** Export `defineConfig({ ... })` with `output.path`. Set `output.format` and `output.lint` to `'auto'`, `false`, or a listed tool.

### KUBB_INVALID_TREE {#kubb-invalid-tree}

The tree an adapter returned breaks a rule plugins rely on, such as a ref to a missing schema. Only [`assertTree`](/docs/6.x/reference/kit/adapters#test-an-adapter) reports it, never a build.

**Fix:** Change the adapter's `parse` method. The message lists where each problem is.

### KUBB_INVALID_PLUGIN_OPTIONS {#kubb-invalid-plugin-options}

The options of a plugin, or an extension in the config, cannot work as given:

- `group` with file output (`output.mode: 'file'`, or an `output.path` with an extension).
- `sdk.mode: 'tag'` with file output on `@kubb/plugin-fetch`, `@kubb/plugin-axios`, or `@kubb/plugin-ky`.
- A value the plugin does not accept.
- An `include`, `exclude`, or `override` entry that is not a filter object, or has an invalid `pattern` regular expression.
- A `plugins` or `adapter` value that is not an extension, such as `pluginTs` instead of `pluginTs()`.
- A plugin's `setup` that returns a [part](/docs/6.x/reference/kit/plugins#plugin-parts) with an unknown name or the wrong type.
- An adapter's `setup` that returns anything but `{ options }`.
- A plugin with `hooks`, which was built for Kubb 5. Install a version that supports Kubb 6.
- A list as `resolver`. Merge it into one with `Resolver.merge(...list)`.
- Several client plugins without a `client` option on the plugin that calls them.
- The same plugin twice, or a cycle in plugin `dependencies`.
- An extension without `meta.name`.
- A `@kubb/plugin-faker` `dateParser` that cannot format the adapter's `dateType: 'date'` values.

**Fix:** Change what the message names. For file output, remove `group`, use `sdk.mode: 'flat'`, or write to a directory.

### KUBB_INVALID_SERVER_VARIABLE {#kubb-invalid-server-variable}

A server variable resolves to a value outside its `enum`.

**Fix:** Set an `enum` value in the adapter's `server.variables`, or fix the spec.

### KUBB_LEGACY_INPUT {#kubb-legacy-input}

`input` is a v4 `{ path }` or `{ data }` wrapper.

**Fix:** Pass the value directly, such as `input: './petStore.yaml'`.

### KUBB_LINT_FAILED {#kubb-lint-failed}

The [`output.lint`](/docs/6.x/reference/configuration#outputlint) tool failed. Kubb still writes the files.

**Fix:** Run the linter on the output folder, and relax its rules there.

### KUBB_MISSING_DEPENDENCY {#kubb-missing-dependency}

Something the run needs is not installed or not in the config:

- A plugin in another plugin's `dependencies`. `kubb init` also reports one you did not choose.
- A client plugin or a type source for a plugin that calls the API, such as `@kubb/plugin-react-query`.
- `@kubb/studio` for `kubb studio`.
- A plugin package or `@kubb/build` for `kubb studio build`.

**Fix:** Install the package the message names, and add a missing plugin to `plugins`.

### KUBB_MODULE_NOT_FOUND {#kubb-module-not-found}

Kubb Studio changes the options of an adapter whose package is not installed.

**Fix:** Install the adapter package in the project, or change its options in the config file.

### KUBB_PATH_TRAVERSAL {#kubb-path-traversal}

A resolved path escapes `output.path`, so Kubb refuses to write it.

**Fix:** Keep `output.path`, `group.name`, and resolver `file.path` results inside it. Strip `..` and separators from spec names.

### KUBB_PLUGIN_FAILED {#kubb-plugin-failed}

A plugin threw, with the error as the cause, or called `ctx.error`. Authors can raise a stable code with [`Diagnostics.Error` or `Diagnostics.report`](/docs/6.x/reference/kit/engine#diagnostics).

**Fix:** Check the plugin options and the node at `at:`, then report the [crash](#crashes).

### KUBB_PLUGIN_NOT_FOUND {#kubb-plugin-not-found}

A plugin that the run, `kubb init`, or Kubb Studio asks for is missing:

- A required plugin is not in the config.
- [`getResolver`](/docs/6.x/reference/kit/resolvers) gets an unknown name.
- `kubb init --plugins` gets an id the registry does not list.
- Kubb Studio sends a plugin that is not installed.

**Fix:** Add the plugin to `plugins` in any order, remove the plugin that needs it, or fix the name. Do not add `@kubb/plugin-oas`: the built-in adapter reads OpenAPI.

### KUBB_POST_GENERATE_FAILED {#kubb-post-generate-failed}

An [`output.postGenerate`](/docs/6.x/reference/configuration#outputpostgenerate) command exited non-zero, or Node.js refused to start it. Kubb still writes the files.

**Fix:** Run the command from the project root to see the error. If you run Kubb with `node --permission`, add `--allow-child-process`.

### KUBB_REF_NOT_FOUND {#kubb-ref-not-found}

A `$ref` points at a missing definition, or an unreadable file or URL. Inside an `x-` extension, it is a warning. A refused local file reports `KUBB_ACCESS_REFUSED`. See [External `$ref` files](/docs/6.x/reference/configuration#external-refs).

**Fix:** Add the definition or file, or fix the `$ref`, then run [`kubb validate`](/docs/6.x/reference/commands/validate).

### KUBB_REGISTRY_FAILED {#kubb-registry-failed}

`kubb add` without an id found no extensions in the registry.

**Fix:** Try again later, and check that `https://kubb.dev/registry/index.json` opens on your network.

### KUBB_RENDER_FAILED {#kubb-render-failed}

A JSX template returned bare text, a Promise from an `async` component, or a React element.

**Fix:** Keep components synchronous, set `jsxImportSource` to `kubb/jsx` (or `@kubb/renderer-jsx` without `kubb`), and wrap text in `<Code>` or `<Raw>`.

### KUBB_STUDIO_BUILD_FAILED {#kubb-studio-build-failed}

[`kubb studio build`](/docs/6.x/reference/commands/studio) could not package the output:

- The output is too large.
- Two files map to the same path.
- A path is too long.
- The `dist` build failed.

**Fix:** Follow the message, such as fewer files with `include` or `exclude`.

### KUBB_STUDIO_COMMAND_REFUSED {#kubb-studio-command-refused}

The runner refused a Studio command: a missing permission, a running command, or an invalid request.

**Fix:** Grant the permission with `kubb studio permissions`, or wait.

### KUBB_STUDIO_INCOMPATIBLE {#kubb-studio-incompatible}

Studio needs a newer runner.

**Fix:** Upgrade `kubb`, or pull the latest `kubblabs/kubb-runner` image.

### KUBB_STUDIO_NOT_PAIRED {#kubb-studio-not-paired}

No runner token exists for the Studio URL, and the machine cannot pair, as in CI. `kubb studio permissions` also reports it before you pair.

**Fix:** Run `kubb studio pair` where a browser is available. In CI, use `kubb studio build` or `KUBB_STUDIO_PAIRING_CODE`.

### KUBB_STUDIO_PROTOCOL {#kubb-studio-protocol}

Studio answered a pairing or token request without required fields.

**Fix:** Retry later, or update `@kubb/cli`.

### KUBB_STUDIO_REFUSED {#kubb-studio-refused}

Studio refused a pairing code, which works once for 5 minutes, or an expired or revoked runner token.

**Fix:** Pair again with [`kubb studio pair`](/docs/6.x/reference/commands/studio). For an MCP-paired runner, get a new code from its `kubb_start_runner` tool.

### KUBB_STUDIO_WORKER_FAILED {#kubb-studio-worker-failed}

The [`kubb studio start`](/docs/6.x/reference/commands/studio#background-connection) worker failed to start, stop, or verify, or already runs here.

**Fix:** Read the `worker.log` path `kubb studio start` prints. Run `kubb studio stop` before `kubb studio run`. Set `KUBB_STUDIO_CONTROL_PORT` when the port is taken.

### KUBB_UNKNOWN {#kubb-unknown}

An error without a Kubb code from outside a plugin or adapter, such as a folder Kubb cannot write to. It has no docs link.

**Fix:** Read the message and the `--verbose` stack. To report it, include the `versions:` line of the [plain output](/docs/6.x/reference/commands/generate#plain-output).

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

It is an error when a `pattern` is not a valid JavaScript regular expression and a plugin such as `@kubb/plugin-zod` prints it.

**Fix:** Run [`kubb validate`](/docs/6.x/reference/commands/validate), which lists every problem as an error and exits with code 1. Or set `validate: false`. Rewrite a `pattern` in JavaScript syntax.

### KUBB_OUTPUT_PASSES_SKIPPED {#kubb-output-passes-skipped}

[`output.write`](/docs/6.x/reference/configuration#outputwrite) is `false`, so no file is on disk for the `output.format`, `output.lint`, or `output.postGenerate` you set. Kubb skips them.

**Fix:** Remove those options, or run the tools on the files you write from the result. To let Kubb write the files and run the tools, remove `output.write: false`.

### KUBB_OUTSIDE_OUTPUT {#kubb-outside-output}

A plugin wrote a file outside `output.path` and `shared.path`, which `output.clean` never removes.

**Fix:** Keep the plugin's `output.path` and `group.name` paths inside `output.path`.

### KUBB_PLUGIN_WARNING {#kubb-plugin-warning}

A plugin warns about something it can work around:

- It called `ctx.warn`. Authors can set a `code`, `help`, and `location` in the second argument.
- Another plugin read its resolver with [`getResolver`](/docs/6.x/reference/kit/resolvers) before its `setup`, so that reader keeps the default resolver.
- It sets `output.barrel.namespace` but writes to the output root, so it gets no namespaces.

**Fix:** Adjust the input or the plugin options. In your own plugin, call `ctx.getResolver` in a template or a later hook.

### KUBB_SHARED_FILE_MISMATCH {#kubb-shared-file-mismatch}

Configs with the same `shared.path` generated different content for one shared file. The last write wins.

**Fix:** Give those configs the same plugin options and banner.

### KUBB_UNSUPPORTED_FORMAT {#kubb-unsupported-format}

Kubb has no type for a schema `format`, so it uses the base type. It reports each format once, with a count.

**Fix:** Use a supported format, or handle it in a plugin. When a plugin handles the format, add the code to [`diagnostics.ignore`](/docs/6.x/reference/configuration#diagnostics).

## Info

### KUBB_DEPRECATED {#kubb-deprecated}

The spec marks a schema or property `deprecated`, whether or not anything references it.

A plugin reports this code as a warning when a `printer.nodes` handler prints a schema name without importing it, or a resolver replaces `imports`. The plugin adds the import for now, and its next major does not.

**Fix:** Move off the deprecated schema. For the warning, pass the import to `this.import` in the handler. To hide the message, add the code to [`diagnostics.ignore`](/docs/6.x/reference/configuration#diagnostics).

### KUBB_PERFORMANCE {#kubb-performance}

The time a plugin spent in [the walk](/docs/6.x/reference/kit/hooks#the-walk), which runs its templates, and in its `finalize`. `--verbose` shows it. The time of `setup`, writing files, format, lint, and post-generate is not in it.

**Fix:** None needed.

### KUBB_PLUGIN_INFO {#kubb-plugin-info}

A plugin called `ctx.info`, shown in the summary. Authors can set a `code`, `help`, and `location` in the second argument.

**Fix:** None needed.

## Update check {#update-check}

At most once every 24 hours, even when npm does not answer, Kubb checks npm for a newer version and caches the answer in `KUBB_HOME` (default `~/.kubb`).

- `kubb generate` shows the new version in a box after the run.
- Other commands, `kubb --version`, and `kubb --help` print a line that starts with `Update available:` to stderr.
- CI, detected from variables such as `CI` or `GITHUB_ACTIONS`, skips the check.
- The notice stays off outside a terminal, for an AI agent, and with `--json`.
