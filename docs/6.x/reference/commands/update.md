---
layout: doc
title: kubb update - Update extensions to the pinned version
description: The update command moves installed Kubb extensions to the version
  the Kubb extension registry pins, or lists the available updates with --dry-run.
outline:
  - 2
  - 3
order: 5
navigation:
  title: kubb update
  icon: i-iconoir-refresh-double
---

# kubb update

`kubb update` moves installed extensions to the version the registry pins.

```shell [Usage]
kubb update [ids...] [options]
```

- It never changes `kubb.config.ts`, and never downgrades.
- Run `kubb generate` afterward to regenerate.

[Extension commands](/docs/6.x/reference/commands#extension-commands) covers ids, versions, and project files.

## Arguments

::field-group

:::field{name="[ids...]" type="string"}
The [registry ids](/docs/6.x/reference/commands#ids) to update. Without ids, it checks every installed extension the registry lists.
:::

::

## Options {#options}

| Flag          | Default | What it does                                                                                       |
| ------------- | ------- | -------------------------------------------------------------------------------------------------- |
| `--yes`, `-y` | `false` | Skips the prompts, and installs the updates that [start selected](#update-scope)                   |
| `--dry-run`   | `false` | Lists the updates, then stops                                                                      |
| `--json`      | `false` | Prints [the result as JSON](/docs/6.x/reference/commands#setup-json). Needs `--yes` or `--dry-run` |

## Examples

```shell [Terminal]
kubb update --dry-run                    # list updates, install nothing
kubb update plugin-zod plugin-ts --yes   # two extensions, no prompt
```

## Which extensions it updates {#update-scope}

An extension is outdated when it is:

- Older than the pinned version.
- Listed in `package.json`, but not installed.

| Update                                        | In the list              | With `--yes`             |
| --------------------------------------------- | ------------------------ | ------------------------ |
| Minor or patch                                | Selected                 | Installed                |
| Major, and you named its id                   | Selected                 | Installed                |
| Major, without its id                         | Not selected             | Left out                 |
| Does not support your Kubb or Node.js version | Skipped, with the reason | Skipped, with the reason |

After the extensions, it installs the [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) that the new versions list and the project lacks.

## Exit codes {#exit-codes}

| Code | When                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------ |
| `0`  | The updates are installed, nothing is outdated, or a prompt was canceled                               |
| `1`  | A named extension is not installed or not compatible, the registry is unreadable, or the install fails |
| `2`  | An id is malformed (nothing updates), or a flag is unknown                                             |
| `3`  | The updates are installed, but a runtime library did not install                                       |

When one id is not installed, the other ids still update.
