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
  E --> F[Edit kubb.config.ts]
```

## Arguments

| Argument | What it does                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| `[id]`   | The [registry id](/docs/5.x/reference/commands#ids). Without it, the CLI asks to [pick an extension](#add-search). |

## Pick an extension {#add-search}

Without an id, `kubb add` lists the registry. Typing filters on the id, display name, and description. An installed extension shows `installed` and cannot be picked.

## Preview and summary {#add-preview}

Before it asks, the CLI shows the required plugins, the packages to install, and the config lines to add:

```text [Output]
◇  Plugin plugin-faker v5.3.2 · Generates a Faker.js mock-data factory for every schema in your…
│  Needs     plugin-ts ✓ installed
│  Installs  @kubb/plugin-faker@5.3.2
│  Config    kubb.config.ts
│    + import { pluginFaker } from '@kubb/plugin-faker'
│    + plugins: [pluginTs(), pluginFaker()],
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

| Code | When                                                                                        |
| ---- | ------------------------------------------------------------------------------------------- |
| `0`  | The extension is added, or a prompt was canceled.                                           |
| `1`  | The id is not in the registry.                                                              |
| `1`  | The registry cannot be read, or the extension does not support the Kubb or Node.js version. |
| `1`  | No config is found for a plugin or parser, the install fails, or the config edit fails.     |
| `2`  | The id is not `owner/slug` or `slug`, `--yes` has no id, or a flag is unknown.              |

## Less common cases {#less-common-cases}

### Command output {#command-output}

The summary lists the packages, the added calls, the next step (`kubb generate`), and the extension's options page. Its title gives the outcome:

| Summary title                             | When                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `Plugin ready`                            | Installed and added to the config.                                      |
| `Plugin configured`                       | Added to the config with `--no-install`.                                |
| `Plugin already configured`               | The plugin was already in the config.                                   |
| `Plugin needs configuration`              | Installed, but the printed snippet must be added to the config by hand. |
| `Plugin configured; dependencies missing` | Added without the declined required plugins.                            |

Adapters and parsers say `Adapter` and `Parser` instead, except in `Plugin configured; dependencies missing`, which every kind uses.

### Config edits {#config-edits}

When `kubb add` cannot write the extension into the config, add the printed import and call by hand, then run `kubb generate`.

- An extension already in its array is left alone.
- Besides a `plugins` value that is not an array literal, an export name already imported from another module blocks the edit.
- An adapter is never written, so its manual snippet does not set exit code 1.
