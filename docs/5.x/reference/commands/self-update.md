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

`kubb self-update` updates the Kubb CLI to the latest version on npm. It uses the package manager that installed Kubb, so you don't need to remember whether you used `npm`, `pnpm`, `yarn`, or `bun`.

```shell [Terminal]
kubb self-update
```

```text [Output]
◇  Installed kubb v5.34.0 with pnpm in 4.2s
└  Updated Kubb v5.14.2 → v5.34.0
```

When a newer version is out, commands other than `generate` and `self-update` end with this line on stderr in an interactive terminal:

```text [Output]
Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.
```

See [Update check](/docs/5.x/reference/diagnostics#update-check) for when Kubb checks.

## Options

| Flag        | Alias | Default | What it does                                  |
| ----------- | ----- | ------- | --------------------------------------------- |
| `--dry-run` |       | `false` | Print the install command without running it. |

## How Kubb finds the install {#how-kubb-finds-the-install}

Kubb reads the path of the running `kubb` and updates the same package, `kubb` or `@kubb/cli`.

| Installed with                           | What `self-update` runs                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm install -g`                         | `npm i -g kubb@latest`                                                                                  |
| `pnpm add -g`                            | `pnpm add -g kubb@latest`                                                                               |
| `yarn global add`                        | `yarn global add kubb@latest`                                                                           |
| `bun add -g`                             | `bun add -g kubb@latest`                                                                                |
| A project dependency                     | Installs `kubb@latest` in the nearest `package.json` that lists it, with the project's package manager. |
| Volta                                    | Nothing. Prints `volta install kubb@latest` to run.                                                     |
| `npx`, `pnpm dlx`, `yarn dlx`, or `bunx` | Nothing. Prints `npx kubb@latest` to run.                                                               |

For a project dependency, Kubb reads the package manager from the `packageManager` field or the lock file at or above that `package.json`, so a package in a monorepo uses the repository's package manager. At a pnpm workspace root it adds `-w`, and at a Yarn 1 workspace root `-W`.

After a project update, run [`kubb update`](/docs/5.x/reference/commands/update) to update the installed extensions too.

## Exit codes {#exit-codes}

| Code | When                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------ |
| `0`  | Kubb is updated, already up to date, or the command printed what to run.                         |
| `1`  | npm cannot be reached, the install fails, or no `package.json` lists Kubb for a project install. |
| `2`  | A flag is unknown.                                                                               |
