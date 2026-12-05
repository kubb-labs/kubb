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

`kubb update` moves installed extensions to the version the registry pins. It shows each version change, asks which updates to install, installs them, then offers to generate again. It never changes `kubb.config.ts` and never downgrades.

Ids, versions, and project files work as in [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Terminal]
kubb update                              # check every installed extension
kubb update --dry-run                    # list updates, install nothing
kubb update plugin-zod plugin-ts --yes   # two extensions, no prompt
```

## Arguments

| Argument   | What it does                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `[ids...]` | The [registry ids](/docs/5.x/reference/commands#ids) to update. Without ids, it checks every installed extension the registry lists. |

## Pick the updates

```text [Output]
◇  Checked 3 extensions against the registry
│  Extension         Current  Latest
│  @kubb/plugin-ts   5.0.0    5.2.0       minor
│  @kubb/plugin-zod  5.2.0    6.0.0       major · breaking
│  @kubb/plugin-msw  5.4.2    up to date
│
◆  Pick the extensions to update
│  ◼ plugin-ts · 5.0.0 → 5.2.0
│  ◻ plugin-zod · 5.2.0 → 6.0.0 · major
│  ↑/↓ to navigate • Space: select • Enter: confirm
```

- Rows are sorted by id. Each shows the id, `(community)` for an extension outside `kubb-labs`, the version change, and `major` for a major update.
- Minor and patch updates start selected.
- A major starts unselected unless its id was named.
- After the updates, it installs the [runtime libraries](/docs/5.x/reference/commands/add#add-runtime-dependencies) the new versions list and the project lacks, as regular dependencies.
- It then asks before it generates again.

## Which extensions it updates {#update-scope}

An extension gets an update when its installed version is older than the pinned one, or when `package.json` lists it but it is not installed. Kubb skips an update that does not support the Kubb or Node.js version and prints `Skipped <id>: <reason>`. See [Command output](#command-output).

## Options {#options}

| Flag        | Alias | Default | What it does                                                                                        |
| ----------- | ----- | ------- | --------------------------------------------------------------------------------------------------- |
| `--yes`     | `-y`  | `false` | Skip the prompts. Installs every update except majors that were not named, and does not regenerate. |
| `--dry-run` |       | `false` | List the updates, then stop. Nothing changes.                                                       |

> [!TIP]
> Pass `--yes` in scripts and CI, where no one can answer the prompt.

## Exit codes {#exit-codes}

| Code | When                                                                                                                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The updates are installed, nothing is outdated, or a prompt was canceled. Also when the generation after the install fails.                                                                               |
| `1`  | An id is not installed (the other ids still update), a named extension's update is not compatible, the registry cannot be read, or the install fails. A failed runtime library install keeps the updates. |
| `2`  | An id is not `owner/slug` or `slug` (nothing updates), or a flag is unknown.                                                                                                                              |

## Less common cases {#less-common-cases}

### Command output {#command-output}

To generate again, `kubb update` finds the config like [`kubb generate`](/docs/5.x/reference/commands/generate). The summary lists installed and skipped packages and changed files.

| Case                                      | Result                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A named id matches no installed extension | It prints `<id> is not installed, or not in the registry.` After an install, the summary says `Some extensions not updated`. |
| Nothing is outdated                       | The summary says `Already up to date`.                                                                                       |
| The generation after the install fails    | The summary says `Extensions updated; generation failed`.                                                                    |
| The runtime library install fails         | The summary says `Extensions updated; runtime libraries missing` and names the libraries to add.                             |
