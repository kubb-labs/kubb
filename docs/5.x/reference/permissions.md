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

A permission lets [Kubb Studio](https://kubb.studio) do one thing on the machine that runs [`kubb studio`](/docs/5.x/reference/commands/studio). The runner reports and enforces them, so Studio cannot turn one on. [Security](/docs/5.x/reference/security) covers what a spec may read.

## Flags {#flags}

Each permission is off by default and granted per machine by a flag. The CLI asks once per project for each missing one, except in CI, outside a terminal, or for a runner paired with a code.

```shell
npx kubb studio start --allow-read --allow-write
```

| Flag                  | Lets Studio                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--allow-read`        | Read generated file contents, including files in `output.path` on connect. Without it, Studio sees only paths. |
| `--allow-read-input`  | Read the Kubb AST and the OpenAPI document a run generated from                                                |
| `--allow-write`       | Write generated files to disk                                                                                  |
| `--allow-config-edit` | Edit the config from the editor, such as plugin options, never [`security`](/docs/5.x/reference/security)      |
| `--allow-add`         | Run `kubb add`, which installs extensions and their runtime libraries and adds them to the config              |
| `--allow-update`      | Run `kubb update`, which updates extensions and their runtime libraries, not the config                        |
| `--allow-remove`      | Run `kubb remove`, which also removes extensions from the config                                               |
| `--allow-input-edit`  | Save the spec it sends, from `kubb studio push` or the editor, and point `input` at it                         |
| `--allow-exec`        | Run the formatter, the linter, and `output.postGenerate`                                                       |

Each permission covers the config change its action needs. The old flags `--allow-install`, `--allow-save-input`, and `--allow-read-ast` still work, with a warning that names the new flag.

`--allow-input-edit` saves a pasted document to `openapi.yaml`, or `openapi.json` for JSON (`openapi-<entry>` for a later config entry). A URL or git file goes into `input` as is. Kubb refuses a private host, such as `localhost`.

The runner keeps recent generations up to the [`KUBB_RUNNER_MAX_GENERATIONS`](/docs/5.x/reference/commands#environment-variables) caps, plus the initial output. Unchanged output keeps its ID across reconnects.

## Turn a permission off {#turn-off}

Flags only add permissions, and a running connection or hosted (managed) runner keeps its own. To turn one off:

1. Run `kubb studio permissions`.
2. Restart running connections with the same `--url` and `--config`, without that `--allow-*` flag.

`pair` keeps saved permissions only for the same runner and URL.
