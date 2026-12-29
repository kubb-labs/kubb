# Kubb browser sandbox

This folder builds the machine that [Kubb Studio](https://kubb.studio) restores in a browser tab, so Kubb runs without an account or an install. [Unkernel](https://github.com/pithings/unkernel) runs it: a Linux kernel compiled to WebAssembly that runs arm64 binaries.

Every stable Kubb release builds the sandbox with that release and uploads it, next to the npm packages and the [runner image](../docker/runner).

## What a build holds

`build.sh` writes four files:

| File           | Holds                                                                                  | Size         |
| -------------- | -------------------------------------------------------------------------------------- | ------------ |
| `alpine.erofs` | Unkernel's stock Alpine image                                                          | About 4 MB   |
| `kubb.erofs`   | The sandbox disk: Node and npm for arm64 musl, `libgcc`, and the project in `project/` | About 140 MB |
| `kubb.snap.gz` | The snapshot: the machine with the runner running and Kubb loaded                      | About 31 MB  |
| `sandbox.json` | The Kubb, Unkernel, Node, and `libgcc` versions of the build                           | Under 1 KB   |

The page downloads `kubb.snap.gz` whole before it starts, so the build fails when the file is over 35 MB. The guest has 1024 MiB of memory.

The project starts with no plugin, like the runner image. The runner in the snapshot lets Studio add extensions with `kubb add`, and keeps what it installs in memory, on top of the read-only disk. An extension from npm installs. One from a GitHub repository does not, because the guest cannot reach GitHub.

The guest's programs do not ask the two hosts themselves. `project/runner.mjs` serves the Kubb registry on guest port 7001 and the npm registry on port 7002, and hands each request to its host without the request's headers. `project/registry.mjs` sends the request `kubb add` makes for the Kubb registry to port 7001. npm asks again for a package in its cache with `If-None-Match`, and the npm registry refuses the CORS preflight a browser sends for that header, so a second `kubb add` on the same machine failed with `E503` when npm asked the registry itself.

## What the page provides

[`@kubb/sandbox`](../packages/sandbox) restores the build in the page. It downloads the folder of its own version, so `@kubb/sandbox` 5.39.0 restores `5.39.0/`, and it gives the guest the same devices the snapshot was taken with: a network card that reaches `kubb.dev` and `registry.npmjs.org` over plain HTTP, and nothing else.

A snapshot restores only on the Unkernel version that took it. The build and `@kubb/sandbox` both take `unkernel` from the catalog in `pnpm-workspace.yaml`, so update it there. A rebuild of a released version stops when that version's `@kubb/sandbox` uses another Unkernel version.

## Build

On Linux with `curl`, `tar`, `npm`, `llvm-strip` (llvm), `mkfs.erofs` (erofs-utils), and Node 24 or later:

```bash
pnpm install
```

```bash
KUBB_VERSION=5.38.0 sandbox/build.sh
```

The files land in `sandbox/dist/`. `KUBB_VERSION` is a published Kubb version, and defaults to the version in `packages/kubb/package.json`. The build ends with a check that restores the snapshot, adds `plugin-ts` from the registry, and generates.

## Publish

The `Build and Publish Browser Sandbox` workflow uploads a build to an S3-compatible bucket, in a folder named after the Kubb version, such as `5.38.0/`. Set these on the repository once:

| Name                           | Kind     | Value                                         |
| ------------------------------ | -------- | --------------------------------------------- |
| `SANDBOX_S3_ENDPOINT`          | Variable | The S3-compatible endpoint                    |
| `SANDBOX_S3_REGION`            | Variable | The region                                    |
| `SANDBOX_S3_BUCKET`            | Variable | The bucket                                    |
| `SANDBOX_S3_ACCESS_KEY_ID`     | Secret   | A key for this bucket only, to read and write |
| `SANDBOX_S3_SECRET_ACCESS_KEY` | Secret   | Its secret                                    |

The workflow runs:

- On a stable release, from `release.yml`, after the npm packages and the runner image are published.
- By hand, for a version whose upload failed. Leave the version empty for the latest. A folder never changes once uploaded. Run it from `main`: a run from another branch builds and checks, and uploads nothing.
- On a pull request that changes `sandbox/` or the `unkernel` catalog entry, without the upload.

Studio picks up a new folder when it updates `@kubb/sandbox`. The release asks platform to update its Kubb catalog only after the upload.
