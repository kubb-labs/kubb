---
layout: doc
title: kubb list - Show installed extensions
description: The list command shows the installed Kubb extensions with their
  registry id, installed version, pinned registry version, and available updates.
outline:
  - 2
  - 3
order: 6
navigation:
  title: kubb list
  icon: i-iconoir-list
---

# kubb list

`kubb list` shows each `package.json` dependency that ships a valid [`kubb-extension.json`](/docs/5.x/reference/kit/manifest) or that the registry lists, with the version the registry pins. It takes no arguments or options. See [Extension commands](/docs/5.x/reference/commands#extension-commands).

```shell [Usage]
kubb list
```

## Output

```text [Output]
ID                    PACKAGE                    INSTALLED  REGISTRY  UPDATE
kubb-labs/plugin-ts   @kubb/plugin-ts            5.4.2      5.4.4     yes
-                     @acme/kubb-plugin-graphql  1.0.0      -         no
```

## Output columns

| Column      | What it shows                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ID`        | The registry id, or `-` when the registry does not list the package.                                                                         |
| `PACKAGE`   | The npm package name.                                                                                                                        |
| `INSTALLED` | The installed version, or `-` when not installed.                                                                                            |
| `REGISTRY`  | The pinned version, or `-` when the registry does not list the package.                                                                      |
| `UPDATE`    | `yes` when the installed version is older than the pinned one, or unknown. [`kubb update`](/docs/5.x/reference/commands/update) installs it. |

- When the registry cannot be read, it prints `Showing installed extensions only: <reason>` and lists the packages that ship a manifest.
- Extensions bundled with `kubb`, such as `@kubb/adapter-oas`, appear only when `package.json` lists them.
- With nothing found, it prints `No installed extensions found.`

## Exit codes {#exit-codes}

| Code | When                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------- |
| `0`  | The list prints, also when the registry is unreachable or nothing is installed.                           |
| `1`  | `KUBB_REGISTRY` is neither an `https://` URL nor an `http://` URL on `localhost`, `127.0.0.1` or `[::1]`. |
| `2`  | A flag is unknown.                                                                                        |
