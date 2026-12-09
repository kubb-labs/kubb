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

## What the page provides

The page restores `kubb.snap.gz` with the same Unkernel version as `sandbox.json` names, and reads the two disks by range request. Update `unkernel` in `package.json` here and in Studio together.

The guest has one network card, and it speaks plain HTTP to two hosts. The page answers them with Unkernel's `fetchRoutes`:

```js
import { fetchRoutes } from 'unkernel/web'

const net = fetchRoutes(undefined, {
  'registry.npmjs.org': 'https://registry.npmjs.org',
  'kubb.dev': 'https://kubb.dev',
})
```

Pass it as `net` to `createKernel`. The snapshot has a network card, and Unkernel restores a snapshot only with the devices it was taken with, so a restore without `net` fails. To restore with no reachable host, pass `fetchRoutes(undefined, {})`. Nothing else is reachable from the guest.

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
- By hand, to build a Kubb version again, such as after an Unkernel update. Leave the version empty for the latest. A folder never changes once uploaded, so give a revision: `2` uploads `5.38.0-2/`. Run it from `main`: a run from another branch builds and checks, and uploads nothing.
- On a pull request that changes `sandbox/`, without the upload.

Studio serves the folder named by its `KUBB_SANDBOX_VERSION`, so set that to the new folder and restart Studio.
