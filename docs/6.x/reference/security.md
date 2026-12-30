---
layout: doc
title: Security - What a $ref in a spec may read
description: Reference for the files and URLs a $ref in a spec may read, for a file, inline, URL, or git input, and what a Kubb Studio runner adds.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Security
  icon: i-iconoir-shield-check
---

# Security

A spec can `$ref` other files and URLs, and Kubb reads them. What it reads can end up in the generated code.

> [!WARNING]
> Generate only from a spec you trust, or [limit the process](/docs/6.x/how-to/recipes#security).

## What a `$ref` may read {#refs}

The kind of [`input`](/docs/6.x/reference/configuration#input) decides:

| `input`                  | Local files                 | URLs |
| ------------------------ | --------------------------- | ---- |
| A file or an inline spec | Any file Kubb can read      | Any  |
| A URL                    | None                        | Any  |
| A git repository         | The files of its repository | Any  |

- The rules are the same for the CLI, `unplugin-kubb`, a script, and a Kubb Studio runner. No option changes them.
- A link inside a git repository is read as plain text, so it cannot reach a file outside the repository.
- A refused file fails the run with [`KUBB_ACCESS_REFUSED`](/docs/6.x/reference/diagnostics#kubb-access-refused), which lists the fixes. Inside an `x-` extension, it is only a warning.

## On a Kubb Studio runner {#runner}

A self-hosted runner generates from the `input` of its own config, and ignores a spec Studio sends.

- Studio can change that `input` only with the [permission](https://kubb.studio/docs/runners/permissions) to do so.
- The runner refuses a change to a file outside the project, or to a URL or git repository on a private address.

A hosted (managed) runner takes a spec from Studio, but not a file path. It fetches a git `input` over `https` and from public addresses only.

> [!WARNING]
> Your config, plugins, and the commands they run have no limits of their own. On a self-hosted runner, [limit the container](https://github.com/kubb-labs/kubb/tree/main/docker/runner#limit-the-container).
