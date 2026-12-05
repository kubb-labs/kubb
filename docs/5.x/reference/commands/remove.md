---
layout: doc
title: kubb remove - Remove a plugin or parser
description: The remove command deletes a plugin or parser from kubb.config.ts
  and uninstalls its package.
outline:
  - 2
  - 3
order: 7
navigation:
  title: kubb remove
  icon: i-iconoir-trash
---

# kubb remove

`kubb remove` deletes a plugin or parser from `kubb.config.ts` and uninstalls its package. It shows the lines it removes and asks first.

Ids, versions, and project files work as in [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Terminal]
kubb remove plugin-zod                  # remove and uninstall
kubb remove plugin-zod --no-uninstall   # keep the package installed
```

```text [Output]
◇  Plugin plugin-zod v5.13.0
│  Config    kubb.config.ts
│    - import { pluginZod } from '@kubb/plugin-zod'
│    - pluginZod({ output: { path: 'zod' } }),
│  Uninstalls @kubb/plugin-zod
│
◆  Remove it?
```

## Arguments

| Argument | Required | What it does                                         |
| -------- | -------- | ---------------------------------------------------- |
| `<id>`   | Yes      | The [registry id](/docs/5.x/reference/commands#ids). |

## What it removes

`kubb remove` drops the call and its unused import, and leaves the generated files on disk. With [`output.clean`](/docs/5.x/reference/configuration#outputclean), the next `kubb generate` removes them.

| It refuses to remove                                 | Because                                |
| ---------------------------------------------------- | -------------------------------------- |
| The adapter                                          | A config needs one. Change it by hand. |
| The last parser                                      | A config needs at least one.           |
| An extension another plugin in the config depends on | Remove that plugin first.              |

`@kubb/parser-ts`, `@kubb/parser-md`, and `@kubb/plugin-barrel` ship with `kubb`, so they leave the config but stay installed. See [Command output](#command-output).

## Options {#options}

| Flag              | Alias | Default | What it does                                               |
| ----------------- | ----- | ------- | ---------------------------------------------------------- |
| `--config <path>` | `-c`  |         | Path to the Kubb config to edit.                           |
| `--yes`           | `-y`  | `false` | Skip the confirmation.                                     |
| `--no-uninstall`  |       |         | Edit the config only and keep the package installed.       |
| `--dry-run`       |       | `false` | Show what the command would uninstall or write, then stop. |

> [!TIP]
> Pass `--yes` in scripts and CI, where no one can answer the prompt.

## Exit codes {#exit-codes}

| Code | When                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| `0`  | The extension is removed, is not in the project, or a prompt was canceled.                                  |
| `1`  | The id is not in the registry, no config is found, the extension cannot be removed, or the uninstall fails. |
| `2`  | The id is missing or not `owner/slug` or `slug`, or a flag is unknown.                                      |

## Less common cases {#less-common-cases}

### Command output {#command-output}

- `kubb remove` also removes a call that Kubb Studio switched off.
- A package that another config entry still imports stays installed.
- Only plugins that run count as dependents, so a plugin Studio switched off does not block the removal.
- When the extension is not in the project, nothing changes.
