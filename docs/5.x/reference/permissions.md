---
layout: doc
title: Permissions - What Kubb Studio may do on your machine
description: Reference for the permissions a Kubb Studio runner grants. Each --allow flag of kubb studio, what it lets Studio do, and how to turn one off.
outline:
  - 2
  - 3
order: 10
navigation:
  title: Permissions
  icon: i-iconoir-key
---

# Permissions

A permission lets [Kubb Studio](https://kubb.studio) do one thing on the machine that runs [`kubb studio`](/docs/5.x/reference/commands/studio). A flag grants each one, per machine. The runner reports its permissions on connect and enforces them itself, so Studio cannot turn one on.

[Security](/docs/5.x/reference/security) covers which files and hosts a spec may read, set in `kubb.config.ts`.

## Flags {#flags}

Each permission is off by default. The CLI asks once per project for each one not passed as a flag. It asks nothing in CI, outside an interactive terminal, or for a runner paired with a code, so pass the flags the run needs.

| Flag                  | Lets Studio                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--allow-read`        | Read generated file contents                                                                                   |
| `--allow-read-input`  | Read the parsed input spec (the Kubb AST) and the OpenAPI document a run generated from                        |
| `--allow-write`       | Write generated files to disk                                                                                  |
| `--allow-config-edit` | Change plugin options in `kubb.config.ts`                                                                      |
| `--allow-add`         | Add extensions, and the runtime libraries they list, with `kubb add`, which also adds them to `kubb.config.ts` |
| `--allow-update`      | Update extensions, and install the runtime libraries they list, with `kubb update`, leaving the config as is   |
| `--allow-remove`      | Remove extensions with `kubb remove`, which also removes them from `kubb.config.ts`                            |
| `--allow-input-edit`  | Save the input spec it sends, from `kubb studio push` or the Studio editor, and point `input` at it            |
| `--allow-exec`        | Run the formatter, the linter, and `output.postGenerate`                                                       |

```shell
npx kubb studio start --allow-read --allow-write
```

Each permission covers the `kubb.config.ts` change its own action needs. `--allow-config-edit` covers every other config edit from the Studio editor, such as plugin options or adding a plugin to the list.

The old flags `--allow-install`, `--allow-save-input`, and `--allow-read-ast` still work. The CLI prints a deprecation warning that names the new flag.

## What each one changes {#details}

- Without `--allow-read`, a session still generates and reports file paths, but Studio cannot show their contents.
- With `--allow-read`, Studio loads the files already in `output.path` on connect, so they can be browsed before **Generate**.
- `--allow-config-edit` covers plugin options. Studio cannot change the [`security`](/docs/5.x/reference/security) option with any permission.
- `--allow-input-edit` saves the input spec Studio sends and points `input` at it. A pasted document goes to `openapi.yaml`, or `openapi.json` for JSON (`openapi-<entry>` for a later config entry). A URL or git file goes into `input` as is. Kubb refuses one whose host is not public, such as `localhost`.
- The runner keeps recent generations up to the [`KUBB_RUNNER_MAX_GENERATIONS`](/docs/5.x/reference/commands#environment-variables) caps, with a separate budget for the initial output. Unchanged output keeps its ID across reconnects.

## Turn a permission off {#turn-off}

> [!WARNING]
> Flags only add permissions. `pair` keeps the saved ones only when it pairs the same runner with the same Studio URL. To turn one off, run `kubb studio permissions`, then restart any running connection, which keeps the old permissions. Restart with the same `--url` and `--config`, but without that permission's `--allow-*` flag, which would grant it again.

## Managed runners {#managed}

A hosted (managed) runner keeps the permissions it was started with.
