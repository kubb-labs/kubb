---
layout: doc
title: kubb remove - Remove plugins or parsers
description: The remove command deletes plugins or parsers from kubb.config.ts
  and uninstalls their packages. It refuses a plugin that another plugin still needs.
outline:
  - 2
  - 3
order: 8
navigation:
  title: kubb remove
  icon: i-iconoir-trash
---

# kubb remove

`kubb remove` deletes plugins or parsers from `kubb.config.ts`, after a preview and confirmation, and uninstalls their packages. See [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Usage]
kubb remove [ids...] [options]
```

## Arguments

| Argument   | What it does                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `[ids...]` | The [registry ids](/docs/5.x/reference/commands#ids). Without ids, the CLI asks you to [pick extensions](#remove-pick). |

Several ids are removed in turn, each before the plugins it needs, with its own preview and summary. Other ids keep your order. Answering no keeps that plugin and skips the ids it needs. Ctrl+C or Esc stops the run.

## Options {#options}

| Flag             | Default | What it does                                          |
| ---------------- | ------- | ----------------------------------------------------- |
| `--config`, `-c` |         | Path to the Kubb config to edit.                      |
| `--yes`, `-y`    | `false` | Skip the confirmation. Needs an id.                   |
| `--no-uninstall` |         | Edit the config only and keep the package installed.  |
| `--dry-run`      | `false` | Show what would be uninstalled or written, then stop. |

## Examples

```shell [Terminal]
kubb remove plugin-zod plugin-faker     # two plugins, one after the other
kubb remove plugin-zod --no-uninstall   # keep the package installed
```

```text [Output]
◇  Plugin plugin-zod v5.13.0
│  Config    kubb.config.ts
│    - import { pluginZod } from '@kubb/plugin-zod'
│    - pluginZod({ output: { path: 'zod' } }),
│  Uninstalls @kubb/plugin-zod
```

## Pick extensions {#remove-pick}

Without ids, `kubb remove` lists installed registry extensions like the [`kubb add` picker](/docs/5.x/reference/commands/add#add-search), except adapters and those that ship with `kubb`. Picking nothing ends with `Remove canceled`, and with nothing to pick the summary says `No installed extensions to remove`.

The list needs a terminal. Without ids, `--yes` or a run outside a terminal, such as in CI, exits with code 2.

## What it removes

`kubb remove` drops the call and its unused import, and leaves the generated files on disk. With [`output.clean`](/docs/5.x/reference/configuration#outputclean), the next `kubb generate` removes them.

| It refuses to remove                                                                                   | Why, and the fix                                   |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| The adapter                                                                                            | A config needs one. Change it by hand.             |
| The last parser                                                                                        | A config needs at least one.                       |
| An extension another plugin depends on                                                                 | Remove that plugin first.                          |
| The only provider of a [capability](/docs/5.x/reference/kit/manifest#requires) another plugin requires | Remove that plugin first, or add another provider. |

Only plugins that run count, so a plugin Kubb Studio switched off does not block.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The extensions are removed, are not in the project, or a prompt was canceled.                                                       |
| `1`  | An id is not in the registry, no config is found, an extension cannot be removed, or the uninstall fails.                           |
| `2`  | An id is not `owner/slug` or `slug` (nothing is removed), no id is passed with `--yes` or outside a terminal, or a flag is unknown. |

With several ids, a failing id sets the exit code, and later ids still run.

## Less common cases {#less-common-cases}

- `@kubb/parser-ts`, `@kubb/parser-md`, and `@kubb/plugin-barrel` ship with `kubb`, so they leave the config but stay installed.
- A package that another config entry still imports stays installed.
- `kubb remove` also removes a call that Kubb Studio switched off.
