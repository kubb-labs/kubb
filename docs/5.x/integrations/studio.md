---
layout: doc
title: Connect a project to Kubb Studio
description: Pair a local Kubb project with Kubb Studio, choose what Studio may read and write, review generated code in the browser, and keep a runner connected.
outline: [2, 3]
order: 1
navigation:
  title: Kubb Studio
  icon: i-iconoir-cube
---

# Connect a project to Kubb Studio

[Kubb Studio](https://kubb.studio) generates and reviews your code from the browser, while Kubb runs on a runner. `kubb studio` needs Kubb 5.31.0 or later, and Studio refuses older runners.

| Runner                                                         | Runs on             | Use it for                                                         |
| -------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------ |
| `kubb studio start`                                            | Your machine        | Your own project                                                   |
| [Docker runner](https://hub.docker.com/r/kubblabs/kubb-runner) | Your infrastructure | A lasting team connection. An org admin approves its pairing.      |
| Browser sandbox                                                | Your browser        | An account-free trial. The spec stays on your device.              |
| `kubb studio build`                                            | CI                  | A package per pull request: [CI builds](/docs/5.x/integrations/ci) |

The Docker image starts with no plugins, so install your extensions first ([setup](https://github.com/kubb-labs/kubb/tree/main/docker/runner)). For MCP clients such as Claude, see [Connect Claude to Kubb Studio](/docs/5.x/ai/studio).

## Connect your project

1. Run `kubb studio start` in the project folder. Each folder pairs as its own runner.
2. Approve the pairing code in Studio and answer the permission prompts.
3. Select the runner in Studio and generate.

The connection runs in the background. `kubb studio list` checks it, `kubb studio stop` ends it, and `kubb studio run` keeps it in the terminal. See [Background connection](/docs/5.x/reference/commands/studio#background-connection) for worker states, logs, and restarts.

> [!IMPORTANT]
> Without a TTY, the CLI skips the permission prompts, so pass the flags the run needs. In CI it does not pair either, so use [`kubb studio build`](/docs/5.x/integrations/ci) with a CI API key.

## Choose permissions {#permissions}

Every permission is off by default, so Studio sees only file paths, progress, and file hashes, and never a local spec. The CLI remembers your answers per project. [Permissions](/docs/5.x/reference/permissions) lists every flag, such as `--allow-config-edit`.

| Flag                 | Lets Studio                                                                  |
| -------------------- | ---------------------------------------------------------------------------- |
| `--allow-read`       | Read generated contents and diffs.                                           |
| `--allow-read-input` | Read the input spec as Kubb parsed it.                                       |
| `--allow-write`      | Write to your output folder.                                                 |
| `--allow-exec`       | Run the formatter, linter, and `output.postGenerate`. Needs `--allow-write`. |

## Review and save generated files

Connect with `--allow-read --allow-write` to view diffs and save files.

- Without `--allow-write`, Kubb stages files in a temporary folder and leaves your output unchanged.
- With `--allow-read`, Studio opens your existing output before you generate, and compares each generation with the previous one.
- The runner keeps recent generations in `node_modules/.cache/kubb`, within the [limits](/docs/5.x/reference/commands#environment-variables) you set.

## Build from Studio {#build}

A connected runner builds packages like `kubb studio build` in CI. It needs `--allow-write`, and runs formatter, linter, and `output.postGenerate` only with `--allow-exec`. It also needs `@kubb/build` at the same version as `kubb`, in your project (`npm i -D @kubb/build`) or the Docker image, or the build fails with `Missing dependency: @kubb/build`.

The runner holds no long-lived key. Like GitHub Actions OIDC, it exchanges a short-lived ID token from Studio for a CI key valid for this run only, which Studio revokes when the run ends.

## Keep packages in your own bucket {#own-bucket}

On the Pro and Enterprise plans, Studio can keep a project's build packages in your own S3-compatible bucket, such as Amazon S3, Cloudflare R2, DigitalOcean Spaces, or MinIO. Studio does not store your OpenAPI documents.

1. Create a key that can only put, get, list, and delete objects in that bucket, and only in one folder if you use one.
2. In Studio, open **Settings**, **Integrations**, **S3 storage**, and choose **Add bucket**. Studio writes, reads, lists, and deletes one small test file before it saves the bucket.
3. On the project, choose **Edit**, and under **Package storage** pick the bucket.

New builds go to that bucket. Studio stores the secret key encrypted and never shows it again. The endpoint must use https and point to a public address.
