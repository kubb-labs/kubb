---
layout: doc
title: kubb add - Install extensions from the registry
description: The add command installs plugins, adapters, and parsers from the Kubb
  extension registry at their reviewed version and adds each plugin to kubb.config.ts.
outline:
  - 2
  - 3
order: 4
navigation:
  title: kubb add
  icon: i-iconoir-plus-circle
---

# kubb add

`kubb add` installs extensions at the version the registry pins and adds each plugin or parser to `kubb.config.ts`. For an adapter, it prints the code to add by hand. See [Extension commands](/docs/5.x/reference/commands#extension-commands).

Before it installs an npm version, `kubb add` asks your package manager for the tarball hash that your package registry lists, and compares it with the hash the Kubb registry reviewed. A different hash stops the install with [`KUBB_INTEGRITY_MISMATCH`](/docs/5.x/reference/diagnostics#kubb-integrity-mismatch). The check is skipped for a registry entry that lists no hash, and when the package manager cannot read one, `kubb add` warns and installs without it. After the install, it reads the hash from your lockfile and checks it again, so a registry cannot list one tarball and serve another. Yarn Berry and `bun.lockb` record no comparable hash, so that second check warns and is skipped. `kubb update` and `kubb init` check the same way.

When the pinned version does not support your Kubb or Node.js version, `kubb add` installs the newest older release the registry lists that does. The plan says so in a `Version` line.

```shell [Usage]
kubb add [ids...] [options]
```

## Arguments

| Argument   | What it does                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| `[ids...]` | The [registry ids](/docs/5.x/reference/commands#ids). Without ids, the CLI asks you to [pick extensions](#add-search). |

Several ids are added in turn, each after the plugins it needs, with its own preview, question, install, and summary. Other ids keep your order. Answering no skips that id. Ctrl+C or Esc stops the run.

## Options {#options}

| Flag             | Default | What it does                                             |
| ---------------- | ------- | -------------------------------------------------------- |
| `--config`, `-c` |         | Path to the Kubb config to edit.                         |
| `--yes`, `-y`    | `false` | Skip the confirmation. Needs an id.                      |
| `--no-install`   |         | Edit the config only. A plugin or parser is still added. |
| `--dry-run`      | `false` | Show what the command would install or write, then stop. |

## Examples

```shell [Terminal]
kubb add plugin-zod plugin-faker     # two official plugins by slug
kubb add acme/plugin-graphql --yes   # a community plugin, no prompt
```

Before it asks, the CLI previews the required plugins, the packages, the missing [runtime libraries](#add-runtime-dependencies) (not with `--no-install`), and the config lines:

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

## Pick extensions {#add-search}

Without ids, `kubb add` lists the registry extensions the project has not installed, official ones first, then community ones, each sorted by id. A row reads `plugin-zod · Zod schemas from your spec`, with `(community)` after an id outside `kubb-labs`.

- Extensions that ship with `kubb` are left out. With nothing left, the summary says `No extensions to add`.
- Typing filters on the id, display name, and description. A section title shows only while one of its extensions matches.
- Tab picks, and Enter adds the picked ones in turn. Picking nothing ends with `Add canceled`.
- The list needs a terminal. Without ids, `--yes` or a run outside a terminal, such as in CI, exits with code 2.

## Required plugins {#add-required-plugins}

`kubb add` adds only the ids you pass. The preview's `Needs` line lists the manifest's `dependencies` and a plugin for each [`requires`](/docs/5.x/reference/kit/manifest#requires) capability. Each one is marked `✓ installed` when the config calls it, or `missing`. A plugin the config calls that provides the capability under any option counts.

When something is missing, the summary says `Plugin configured; dependencies missing` and names it. Add it with `kubb add`. To add both at once, pass both ids, such as `kubb add plugin-ts plugin-zod`.

## Runtime libraries {#add-runtime-dependencies}

Some plugins generate code that imports a library, such as `zod`, and list it in their manifest's [`runtimeDependencies`](/docs/5.x/reference/kit/manifest#runtimedependencies). After the plugins install, `kubb add` installs each listed library the project's `dependencies` and `devDependencies` lack, as a regular dependency, because the app ships it.

- A library the project already lists keeps its version. Kubb warns when it is outside the plugin's range.
- When two plugins list one library, the narrower range wins, such as `^4.2.0` over `^4.0.0`. Partly overlapping ranges install what both allow. Without overlap, the plugin you asked for wins, with a warning.
- When the library install fails, `kubb add` still configures the plugins, warns, and exits with code 1. The summary names the libraries to add by hand, as with `--no-install`.

## Config changes {#add-config}

| Extension | Change                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin    | Adds its import and a call at the end of `plugins`.                                                                                               |
| Parser    | Adds its import and a call at the end of `parsers`. Without `parsers`, it also writes the defaults `parserTs()` and `parserTsx()`. |
| Adapter   | Changes nothing and prints the `adapter` line to add by hand, without exit code 1.                                                                |

An extension already in its array is left alone.

> [!WARNING]
> When `plugins` is not an array literal, or an export name is already imported from another module, the CLI prints `Could not edit <file>: <reason>` and the snippet to add by hand, then exits with code 1.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`  | The extensions are added, or a prompt was canceled.                                                                                                                                                          |
| `1`  | An id is not in the registry, the registry is unreadable, the extension does not support the Kubb or Node.js version, no config is found for a plugin or parser, an install fails, or the config edit fails. |
| `2`  | An id is not `owner/slug` or `slug` (nothing is added), no id is passed with `--yes` or outside a terminal, or a flag is unknown.                                                                            |

With several ids, a failing id sets the exit code, and later ids still run.

## Less common cases {#less-common-cases}

The summary lists the packages, the added calls, the next step, and the options page. Adapters and parsers say `Adapter` or `Parser` instead of `Plugin`, except in `Plugin configured; dependencies missing`.

| Summary title                                            | When                                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| `Plugin ready`                                           | Installed and configured.                                                  |
| `Plugin configured`                                      | Configured with `--no-install`.                                            |
| `Plugin already configured`                              | Already in the config.                                                     |
| `Plugin needs configuration`                             | Installed, but the snippet must be added by hand.                          |
| `Plugin configured; dependencies missing`                | A required plugin, or a provider of a required capability, is missing.     |
| `Plugin configured; runtime libraries missing`           | Configured, but the runtime library install failed.                        |
| `Adapter needs configuration; runtime libraries missing` | The snippet must be added by hand, and the runtime library install failed. |
