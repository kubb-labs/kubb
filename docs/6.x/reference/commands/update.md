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

`kubb update` moves installed extensions to their pinned registry version. Run `kubb generate` afterward to regenerate. It never changes `kubb.config.ts` and never downgrades. See [Extension commands](/docs/6.x/reference/commands#extension-commands).

```shell [Usage]
kubb update [ids...] [options]
```

## Arguments

| Argument   | What it does                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `[ids...]` | The [registry ids](/docs/6.x/reference/commands#ids) to update. Without ids, it checks every installed extension the registry lists. |

## Options {#options}

| Flag          | Default | What it does                                                               |
| ------------- | ------- | -------------------------------------------------------------------------- |
| `--yes`, `-y` | `false` | Skip the prompts. Installs every update except majors that were not named. |
| `--dry-run`   | `false` | List the updates, then stop.                                               |

## Examples

```shell [Terminal]
kubb update --dry-run                    # list updates, install nothing
kubb update plugin-zod plugin-ts --yes   # two extensions, no prompt
```

## Which extensions it updates {#update-scope}

An extension is outdated when it is older than the pinned version, or listed in `package.json` but not installed. Kubb skips an update that does not support the Kubb or Node.js version and prints `Skipped <id>: <reason>`.

- The picker sorts rows by id, such as `plugin-zod · 5.2.0 → 6.0.0 · major`, and marks extensions outside `kubb-labs` with `(community)`.
- Minor and patch updates start selected. A major starts unselected unless its id was named.
- After the extensions, it installs the [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) the new versions list and the project lacks.

## Exit codes {#exit-codes}

| Code | When                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The updates are installed, nothing is outdated, or a prompt was canceled.                                                          |
| `1`  | An id is not installed (other ids still update), a named update is incompatible, the registry is unreadable, or the install fails. |
| `2`  | An id is not `owner/slug` or `slug` (nothing updates), or a flag is unknown.                                                       |
| `3`  | The updates are installed, but a runtime library did not install.                                                                  |

## Less common cases {#less-common-cases}

The summary lists installed and skipped packages. Its title marks exceptions:

| Summary title                                   | When                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Some extensions not updated`                   | A named id is incompatible, or matched nothing installed. For the second, Kubb also prints `<id> is not installed, or not in the registry.` |
| `Already up to date`                            | Nothing is outdated.                                                                                                                        |
| `No compatible updates available`               | No update supports the Kubb or Node.js version.                                                                                             |
| `No installed extensions to update`             | The registry lists none of the installed packages, or none of the named ids is installed.                                                   |
| `No updates installed`                          | Nothing was selected, or `--yes` found only majors that were not named.                                                                     |
| `Extensions updated; runtime libraries missing` | The runtime library install failed. It names the libraries to add.                                                                          |
