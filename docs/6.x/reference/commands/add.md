---
layout: doc
title: kubb add - Install extensions from the registry
description: The add command installs plugins and adapters from the Kubb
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

`kubb add` installs extensions at the version the registry pins, and adds each plugin to `kubb.config.ts`.

```shell [Usage]
kubb add [ids...] [options]
```

For an adapter, it prints the code to add by hand. [Extension commands](/docs/6.x/reference/commands#extension-commands) covers ids, versions, and project files.

## Arguments

::field-group

:::field{name="[ids...]" type="string"}
The [registry ids](/docs/6.x/reference/commands#ids). Without ids, the CLI asks you to [pick extensions](#add-search).
:::

::

With several ids:

- Each id is added in turn, with its own preview, question, install, and summary.
- A plugin is added after the plugins it needs. Other ids keep your order.
- Answering no skips that id. Ctrl+C or Esc stops the run.

## Options {#options}

| Flag                    | Default | What it does                                                                                                  |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>` |         | Kubb config to edit                                                                                           |
| `--yes`, `-y`           | `false` | Skips the confirmation. Needs an id                                                                           |
| `--no-install`          |         | Edits the config only. A plugin is still added                                                                |
| `--dry-run`             | `false` | Shows what the command would install or write, then stops                                                     |
| `--json`                | `false` | Prints [the result as JSON](/docs/6.x/reference/commands#setup-json). Needs an id, and `--yes` or `--dry-run` |

## Examples

```shell [Terminal]
kubb add plugin-zod plugin-faker     # two official plugins by slug
kubb add acme/plugin-graphql --yes   # a community plugin, no prompt
```

Before it asks, the CLI shows what it installs and writes:

```text [Output]
◇  Plugin plugin-mcp v5.9.5 · Generates a Model Context Protocol server from your OpenAPI spe…
│
│  Needs     plugin-ts ✓ installed  plugin-zod missing
│  Installs  @kubb/plugin-mcp@5.9.5
│  Runtime   @modelcontextprotocol/server@^2.0.0  zod@^4.2.0
│  Config    kubb.config.ts
│    + import { pluginMcp } from '@kubb/plugin-mcp'
│    + plugins: [pluginTs(), pluginMcp()],
│
◆  Add it?
│  ● Yes / ○ No
└
```

## Pick extensions {#add-search}

Without ids, `kubb add` lists the registry extensions the project has not installed, official ones first.

| To                          | Do this                                                         |
| --------------------------- | --------------------------------------------------------------- |
| Filter the list             | Type part of the id, package name, display name, or description |
| Pick an extension           | Press :kbd{value="Tab"}                                         |
| Add the picked ones in turn | Press :kbd{value="Enter"}                                       |

- `(community)` marks an extension from outside `kubb-labs`.
- The list leaves out extensions that ship with `kubb`, and those that do not support your Kubb or Node.js version.
- The list needs a person at a terminal. Without ids, `--yes`, a run outside a terminal, such as in CI, or a run by an AI coding agent exits with code `2`.

## Required plugins {#add-required-plugins}

`kubb add` adds only the ids you pass. The `Needs` line of the preview lists each plugin in the [`dependencies`](/docs/6.x/reference/kit/manifest#dependencies) of its manifest.

`✓ installed` means that the config calls the plugin. For one that is `missing`, pass both ids, such as `kubb add plugin-ts plugin-zod`.

## Runtime libraries {#add-runtime-dependencies}

Some plugins generate code that imports a library, such as `zod`, and list it in their manifest's [`runtimeDependencies`](/docs/6.x/reference/kit/manifest#runtimedependencies). After the plugin, `kubb add` installs each one that `package.json` lacks, as a regular dependency, because your app ships it.

- A library that `package.json` already lists keeps its version. Kubb warns when it is outside the plugin's range.
- When the library install fails, `kubb add` still configures the plugin, warns, and exits with code `3`.
- After a failed install or `--no-install`, the summary names the libraries to add by hand.

## Config changes {#add-config}

| Extension                   | Change                                                                |
| --------------------------- | --------------------------------------------------------------------- |
| Plugin                      | Adds its import, and a call at the end of `plugins`                   |
| Plugin already in `plugins` | None                                                                  |
| Adapter                     | None. Prints the `adapter` line to add by hand, without exit code `1` |

> [!WARNING]
> The CLI prints `Could not edit <file>: <reason>` and the snippet to add by hand, then exits with code `1`, when:
>
> - `plugins` is not an array literal.
> - The config already imports the plugin's export name from another module.

## Exit codes {#exit-codes}

| Code | When                                                                  |
| ---- | --------------------------------------------------------------------- |
| `0`  | The extensions are added, or a prompt was canceled                    |
| `1`  | An extension is not added                                             |
| `2`  | An id is missing or malformed, or a flag is unknown. Nothing is added |
| `3`  | The extensions are added, but a runtime library did not install       |

Code `1` means one of these:

- An id is not in the registry, or the registry cannot be read.
- The extension does not support the Kubb or Node.js version.
- No config is found for a plugin, or the config edit fails.
- An install fails.

With several ids, a failing id sets the exit code, and later ids still run.

## Less common cases {#less-common-cases}

::accordion

:::accordion-item{label="Which version wins when two plugins need the same library?"}
`kubb add` installs one plugin at a time, so a library that the first plugin installs keeps its version for the next one. `kubb init` and `kubb update` install several plugins at once:

| Ranges                                             | What Kubb installs                            |
| -------------------------------------------------- | --------------------------------------------- |
| One is narrower, such as `^4.2.0` next to `^4.0.0` | The narrower range                            |
| They partly overlap                                | What both allow                               |
| They do not overlap                                | The range of the later plugin, with a warning |

:::

::
