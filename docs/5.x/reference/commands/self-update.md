---
layout: doc
title: kubb self-update - Update the Kubb CLI
description: The self-update command updates the Kubb CLI to the latest version on npm with the package manager that installed it, globally or in the project.
outline:
  - 2
  - 3
order: 10
navigation:
  title: kubb self-update
  icon: i-iconoir-refresh-double
---

# kubb self-update

`kubb self-update` updates the Kubb CLI to the latest npm version with the package manager that installed it. Then run [`kubb update`](/docs/5.x/reference/commands/update) for extensions. See [Update check](/docs/5.x/reference/diagnostics#update-check).

```shell [Usage]
kubb self-update [options]
```

## Options

| Flag        | Default | What it does                                  |
| ----------- | ------- | --------------------------------------------- |
| `--dry-run` | `false` | Print the install command without running it. |

## Examples

```text [Terminal]
$ kubb self-update
◇  Installed kubb v5.34.0 with pnpm in 4.2s
└  Updated Kubb v5.14.2 → v5.34.0
```

## How Kubb finds the install {#how-kubb-finds-the-install}

It updates the running package, `kubb` or `@kubb/cli`.

| Installed with                           | What `self-update` runs                                          |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `npm install -g`                         | `npm i -g kubb@latest`                                           |
| `pnpm add -g`                            | `pnpm add -g kubb@latest`                                        |
| `yarn global add`                        | `yarn global add kubb@latest`                                    |
| `bun add -g`                             | `bun add -g kubb@latest`                                         |
| A project dependency                     | Installs `kubb@latest` in the nearest `package.json` listing it. |
| Volta                                    | Prints `volta install kubb@latest` to run.                       |
| `npx`, `pnpm dlx`, `yarn dlx`, or `bunx` | Prints `npx kubb@latest` to run.                                 |

A project install uses the `packageManager` field or lockfile at or above that `package.json`. At a pnpm workspace root it adds `-w`, and at a Yarn 1 workspace root `-W`.

## Exit codes {#exit-codes}

| Code | When                                                                                          |
| ---- | --------------------------------------------------------------------------------------------- |
| `0`  | Updated, already up to date, or printed what to run.                                          |
| `1`  | npm is unreachable, the install fails, or no `package.json` lists Kubb for a project install. |
| `2`  | A flag is unknown.                                                                            |
