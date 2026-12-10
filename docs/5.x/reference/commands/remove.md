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

`kubb remove` deletes plugins or parsers from `kubb.config.ts` and uninstalls their packages. It shows the lines it removes and asks first.

Ids, versions, and project files work as in [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Terminal]
kubb remove                             # pick from the installed extensions
kubb remove plugin-zod                  # remove and uninstall
kubb remove plugin-zod plugin-faker     # two plugins, one after the other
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

| Argument   | Required | What it does                                                                                                            |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `[ids...]` | No       | The [registry ids](/docs/5.x/reference/commands#ids). Without ids, the CLI asks you to [pick extensions](#remove-pick). |

With several ids, `kubb remove` removes them in turn, each before the plugins it needs. Other ids keep the order you give. Each one gets its own preview, confirmation, and summary. Answering no keeps that plugin, and the ids it needs are skipped without an error. Ctrl+C or Esc stops the run.

## Pick extensions {#remove-pick}

Without ids, `kubb remove` lists the installed extensions that the registry has, the official ones first, then the community ones, each section sorted by id. The rows look like the ones in [`kubb add`](/docs/5.x/reference/commands/add#add-search):

```text [Output]
◆  Pick the extensions to remove
│
│  Search:
│  Official
│  ◻ plugin-zod · Zod schemas from your spec
│
│  Community
│  ◻ acme/plugin-graphql (community) · GraphQL operations
│  ↑/↓ to navigate • Tab: select • Enter: confirm • Type: to search
```

- Adapters and the extensions that ship with `kubb` are left out.
- Tab picks an extension, and Enter removes the picked ones in turn.
- When you pick nothing, the command ends with `Remove canceled` and changes nothing.
- When nothing is left to pick, the summary says `No installed extensions to remove`, and the CLI asks nothing.
- The list needs a terminal. Without ids, a run with `--yes` or outside a terminal, such as in CI, exits with code 2.

## What it removes

`kubb remove` drops the call and its unused import, and leaves the generated files on disk. With [`output.clean`](/docs/5.x/reference/configuration#outputclean), the next `kubb generate` removes them.

| It refuses to remove                                                                                                             | Because                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| The adapter                                                                                                                      | A config needs one. Change it by hand.                                        |
| The last parser                                                                                                                  | A config needs at least one.                                                  |
| An extension another plugin in the config depends on                                                                             | Remove that plugin first.                                                     |
| The only plugin that can provide a [capability](/docs/5.x/reference/kit/manifest#requires) another plugin in the config requires | Remove that plugin first, or add another plugin that provides the capability. |

`@kubb/parser-ts`, `@kubb/parser-md`, and `@kubb/plugin-barrel` ship with `kubb`, so they leave the config but stay installed. See [Command output](#command-output).

## Options {#options}

| Flag              | Alias | Default | What it does                                               |
| ----------------- | ----- | ------- | ---------------------------------------------------------- |
| `--config <path>` | `-c`  |         | Path to the Kubb config to edit.                           |
| `--yes`           | `-y`  | `false` | Skip the confirmation. Needs an id.                        |
| `--no-uninstall`  |       |         | Edit the config only and keep the package installed.       |
| `--dry-run`       |       | `false` | Show what the command would uninstall or write, then stop. |

> [!TIP]
> Pass `--yes` in scripts and CI, where no one can answer the prompt.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The extensions are removed, are not in the project, or a prompt was canceled.                                                       |
| `1`  | An id is not in the registry, no config is found, an extension cannot be removed, or the uninstall fails.                           |
| `2`  | An id is not `owner/slug` or `slug` (nothing is removed), no id is passed with `--yes` or outside a terminal, or a flag is unknown. |

With several ids, an id that fails sets the exit code, and the ids after it still run.

## Less common cases {#less-common-cases}

### Command output {#command-output}

- `kubb remove` also removes a call that Kubb Studio switched off.
- A package that another config entry still imports stays installed.
- Only plugins that run count as dependents, so a plugin Studio switched off does not block the removal.
- When the extension is not in the project, nothing changes.
