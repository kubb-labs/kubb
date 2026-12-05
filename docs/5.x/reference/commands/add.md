---
layout: doc
title: kubb add - Install an extension from the registry
description: The add command installs a plugin, adapter, or parser from the Kubb
  extension registry at its reviewed version and adds a plugin to kubb.config.ts.
outline:
  - 2
  - 3
order: 4
navigation:
  title: kubb add
  icon: i-iconoir-plus-circle
---

# kubb add

`kubb add` installs an extension at the version the registry pins and adds a plugin or parser to `kubb.config.ts`. For an adapter, it prints the code to add by hand.

Ids, versions, and project files work as in [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Terminal]
kubb add                             # search the registry
kubb add plugin-zod                  # an official plugin by slug
kubb add acme/plugin-graphql --yes   # a community plugin, no prompt
kubb add plugin-zod --no-install     # edit the config only
```

```mermaid
flowchart LR
  A[Resolve id] --> B[Read manifest]
  B --> C{Supported?}
  C -- no --> X[Exit 1]
  C -- yes --> D[Preview and confirm]
  D --> E[Install package and required plugins]
  E --> R[Install missing runtime libraries]
  R --> F[Edit kubb.config.ts]
```

## Arguments

| Argument | What it does                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| `[id]`   | The [registry id](/docs/5.x/reference/commands#ids). Without it, the CLI asks to [pick an extension](#add-search). |

## Pick an extension {#add-search}

Without an id, `kubb add` lists the registry. Typing filters on the id, display name, and description. An installed extension shows `installed` and cannot be picked.

## Preview and summary {#add-preview}

Before it asks, the CLI shows the required plugins, the packages to install, the [runtime libraries](#add-runtime-dependencies) the project lacks (left out with `--no-install`), and the config lines to add:

```text [Output]
◇  Plugin plugin-mcp v5.9.5 · Generates a Model Context Protocol server from your OpenAPI spe…
│  Needs     plugin-zod + adding
│  Installs  @kubb/plugin-zod@5.13.5  @kubb/plugin-mcp@5.9.5
│  Runtime   zod@^4.2.0  @modelcontextprotocol/server@^2.0.0
│  Config    kubb.config.ts
│    + import { pluginZod } from '@kubb/plugin-zod'
│    + import { pluginMcp } from '@kubb/plugin-mcp'
│    + plugins: [pluginTs(), pluginZod(), pluginMcp()],
◆  Add it?
```

After the install, a [summary](#command-output) gives the outcome.

## Required plugins {#add-required-plugins}

When the manifest lists `dependencies` that `kubb.config.ts` lacks, the CLI asks whether to add them too:

| Answer                            | Result                                                                    |
| --------------------------------- | ------------------------------------------------------------------------- |
| `Yes, add both` or `Yes, add all` | Installs them and adds them next to the extension.                        |
| `Only <name>`                     | Adds the extension alone. `kubb generate` fails until the rest are added. |

`--yes` adds them.

## Runtime libraries {#add-runtime-dependencies}

Some plugins generate code that imports a library, such as `zod` for `@kubb/plugin-zod`, and list it in the [`runtimeDependencies`](/docs/5.x/reference/kit/manifest#runtimedependencies) field of their manifest. After `kubb add` installs the plugins, it installs each listed library that the project's `dependencies` and `devDependencies` lack, as a regular dependency, because the app ships it. It leaves a library the project already lists at its version, and warns when that version is outside the plugin's range.

- When two plugins list the same library, the narrower range wins, such as `zod@^4.2.0` for `@kubb/plugin-mcp` over `^4.0.0` for `@kubb/plugin-zod`. When the ranges only partly overlap, it installs the versions both allow. When they do not overlap, the range of the plugin you asked for wins, and `kubb add` warns.
- When the library install fails, `kubb add` still configures the plugins, warns, and exits with code 1. The summary names the libraries to add by hand, as it does with `--no-install`.
- A plugin without `runtimeDependencies` skips this step.

## Config changes {#add-config}

| Extension | Change                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin    | Adds its import and a call at the end of the `plugins` array.                                                                                               |
| Parser    | Adds its import and a call at the end of the `parsers` array. Without `parsers`, it also writes the defaults `parserTs()`, `parserTsx()`, and `parserMd()`. |
| Adapter   | Changes nothing. The CLI prints the import and the `adapter` line to add by hand.                                                                           |

> [!WARNING]
> When the CLI cannot edit the config, such as when `plugins` is not an array literal, it prints `Could not edit <file>: <reason>` and the snippet to add by hand, then exits with code 1. See [Config edits](#config-edits).

## Options {#options}

| Flag              | Alias | Default | What it does                                                     |
| ----------------- | ----- | ------- | ---------------------------------------------------------------- |
| `--config <path>` | `-c`  |         | Path to the Kubb config to edit.                                 |
| `--yes`           | `-y`  | `false` | Skip the confirmation and add the required plugins. Needs an id. |
| `--no-install`    |       |         | Edit the config only. A plugin or parser is still added.         |
| `--dry-run`       |       | `false` | Show what the command would install or write, then stop.         |

> [!TIP]
> Pass `--yes` in scripts and CI, where no one can answer the prompt.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The extension is added, or a prompt was canceled.                                                                                               |
| `1`  | The id is not in the registry.                                                                                                                  |
| `1`  | The registry cannot be read, or the extension does not support the Kubb or Node.js version.                                                     |
| `1`  | No config is found for a plugin or parser, an install fails, or the config edit fails. A failed runtime library install still edits the config. |
| `2`  | The id is not `owner/slug` or `slug`, `--yes` has no id, or a flag is unknown.                                                                  |

## Less common cases {#less-common-cases}

### Command output {#command-output}

The summary lists the packages, the added calls, the next step (`kubb generate`), and the extension's options page. Its title gives the outcome:

| Summary title                                            | When                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `Plugin ready`                                           | Installed and added to the config.                                                               |
| `Plugin configured`                                      | Added to the config with `--no-install`.                                                         |
| `Plugin already configured`                              | The plugin was already in the config.                                                            |
| `Plugin needs configuration`                             | Installed, but the printed snippet must be added to the config by hand.                          |
| `Plugin configured; dependencies missing`                | Added without the declined required plugins.                                                     |
| `Plugin configured; runtime libraries missing`           | Installed and added to the config, but the runtime library install failed.                       |
| `Adapter needs configuration; runtime libraries missing` | Installed, but the printed snippet must be added by hand and the runtime library install failed. |

Adapters and parsers say `Adapter` and `Parser` instead, except in `Plugin configured; dependencies missing`, which every kind uses.

### Config edits {#config-edits}

When `kubb add` cannot write the extension into the config, add the printed import and call by hand, then run `kubb generate`.

- An extension already in its array is left alone.
- Besides a `plugins` value that is not an array literal, an export name already imported from another module blocks the edit.
- An adapter is never written, so its manual snippet does not set exit code 1.
