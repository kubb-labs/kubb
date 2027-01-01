---
layout: doc
title: kubb remove - Remove plugins
description: The remove command deletes plugins from kubb.config.ts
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

`kubb remove` deletes plugins from `kubb.config.ts`, after a preview and confirmation, and uninstalls their packages.

```shell [Usage]
kubb remove [ids...] [options]
```

[Extension commands](/docs/6.x/reference/commands#extension-commands) covers ids and project files.

## Arguments

::field-group

:::field{name="[ids...]" type="string"}
The [registry ids](/docs/6.x/reference/commands#ids). Without ids, the CLI asks you to [pick extensions](#remove-pick).
:::

::

With several ids:

- Each id is removed in turn, with its own preview and summary.
- A plugin is removed before the plugins it needs. Other ids keep your order.
- Answering no keeps that plugin, and skips the ids it needs. Ctrl+C or Esc stops the run.

## Options {#options}

| Flag                    | Default | What it does                                                                                                  |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `--config`, `-c <path>` |         | Kubb config to edit                                                                                           |
| `--yes`, `-y`           | `false` | Skips the confirmation. Needs an id                                                                           |
| `--no-uninstall`        |         | Edits the config only, and keeps the package installed                                                        |
| `--dry-run`             | `false` | Shows what would be uninstalled or written, then stops                                                        |
| `--json`                | `false` | Prints [the result as JSON](/docs/6.x/reference/commands#setup-json). Needs an id, and `--yes` or `--dry-run` |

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

Without ids, `kubb remove` lists the installed registry extensions, in the same [picker](/docs/6.x/reference/commands/add#add-search) as `kubb add`.

- The list leaves out adapters and the extensions that ship with `kubb`.
- The list needs a person at a terminal. Without ids, `--yes`, a run outside a terminal, such as in CI, or a run by an AI coding agent exits with code `2`.

## What it removes

- The plugin's call in the config, and its import when nothing else uses it.
- The package.

The generated files stay on disk. With [`output.clean`](/docs/6.x/reference/configuration#outputclean), the next `kubb generate` removes them.

| It refuses to remove                   | Why, and the fix                      |
| -------------------------------------- | ------------------------------------- |
| The adapter                            | A config needs one. Change it by hand |
| An extension another plugin depends on | Remove that plugin first              |

## Exit codes {#exit-codes}

| Code | When                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------- |
| `0`  | The extensions are removed, are not in the project, or a prompt was canceled                       |
| `1`  | An id is not in the registry, no config is found, or an extension cannot be removed or uninstalled |
| `2`  | An id is missing or malformed, or a flag is unknown. Nothing is removed                            |

With several ids, a failing id sets the exit code, and later ids still run.

## Less common cases {#less-common-cases}

::accordion

:::accordion-item{label="When does a package stay installed?"}

- `@kubb/adapter-oas` ships with `kubb`, so it leaves the config but stays installed.
- Another config entry still imports the package.

:::

:::accordion-item{label="What about a plugin that Kubb Studio switched off?"}
It does not block removing a plugin it depends on. `kubb remove` also removes its call.
:::

::
