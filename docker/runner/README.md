<p align="center">
  <a href="https://kubb.studio">kubb.studio</a> ·
  <a href="https://kubb.dev">kubb.dev</a> ·
  <a href="https://github.com/kubb-labs/kubb/issues">Report a Bug</a> ·
  <a href="https://github.com/kubb-labs/kubb/issues">Request a Feature</a>
</p>
<p align="center">
  <a href="https://github.com/kubb-labs/kubb/blob/main/docker/runner/LICENSE"><img alt="license" src="https://shieldcn.dev/badge/license-MIT-blue.svg?variant=secondary&size=xs&theme=zinc&mode=dark"></a>
</p>

---

**kubb.runner** runs [Kubb](https://kubb.dev) on your own machine and connects it to
[Kubb Studio](https://kubb.studio). Your OpenAPI spec and generated files stay on your infrastructure.

## Quick start

```bash
docker run --env-file .env \
  -p 3000:3000 \
  -v runner_kv:/home/kubb/.kubb/cache \
  -v ./kubb.config.ts:/kubb/runner/data/kubb.config.ts \
  -v ./openapi.yaml:/kubb/runner/data/openapi.yaml \
  kubblabs/kubb-runner
```

`--env-file` needs an existing `.env` file; an empty one is fine. The `runner_kv` volume keeps the
connection across restarts. Bind-mounting `kubb.config.ts` and `openapi.yaml` is optional, since the image
ships defaults in `/kubb/runner/data`. The spec file name must match `input` in `kubb.config.ts`, which is
`./openapi.yaml` in the shipped config.

The image starts with an empty plugin list. Install the extensions your project needs before generating.
To install them from Studio, set `KUBB_RUNNER_ALLOW_INSTALL=true` and `KUBB_RUNNER_ALLOW_CONFIG_EDIT=true`
in `.env`. You can also install them in a derived image and supply your own Kubb config.

On its first start the runner logs a URL and a code. Open the URL as a Studio admin and approve the
code.

## Docker Compose

```yaml
services:
  runner:
    image: kubblabs/kubb-runner:latest
    env_file:
      - path: .env
        required: false
    ports:
      - '3000:3000'
    volumes:
      - runner_kv:/home/kubb/.kubb/cache
    restart: unless-stopped

volumes:
  runner_kv:
```

## Environment variables

| Variable                        | Default               | Description                                                                        |
| ------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `PORT`                          | `3000`                | Port the server listens on inside the container.                                   |
| `KUBB_STUDIO_URL`               | `https://kubb.studio` | URL of the Kubb Studio instance to connect to.                                     |
| `KUBB_RUNNER_SECRET`            | _(generated)_         | Fixed machine id, so pairing again after losing the volume reuses the same runner. |
| `KUBB_RUNNER_ALLOW_WRITE`       | `false`               | Set to `true` to allow writing generated files to disk.                            |
| `KUBB_RUNNER_ALLOW_CONFIG_EDIT` | `false`               | Set to `true` to let Studio change plugin options in your config.                  |
| `KUBB_RUNNER_ALLOW_INSTALL`     | `false`               | Set to `true` to let Studio install plugins from the registry with `kubb add`.     |
| `KUBB_RUNNER_ALLOW_UPDATE`      | `false`               | Set to `true` to let Studio update installed plugins with `kubb update`.           |
| `KUBB_RUNNER_ALLOW_REMOVE`      | `false`               | Set to `true` to let Studio remove extensions with `kubb remove`.                  |
| `KUBB_RUNNER_ALLOW_SAVE_INPUT`  | `false`               | Set to `true` to let Studio save the spec it sends as `input` in your config.      |
| `KUBB_RUNNER_ALLOW_READ`        | `false`               | Set to `true` to let Studio read generated files.                                  |
| `KUBB_RUNNER_ALLOW_READ_AST`    | `false`               | Set to `true` to let Studio read the parsed spec.                                  |
| `KUBB_RUNNER_ALLOW_EXEC`        | `false`               | Set to `true` to run the formatter, linter, and `output.postGenerate`.             |

The [Kubb Studio docs](https://kubb.dev/docs/5.x/integrations/studio) list all variables and the full setup guide.

## Build from source

From the repository root, run `pnpm install --frozen-lockfile`, then build the runner and image:

```bash
pnpm --filter kubb.runner build
docker build --pull --tag kubb-runner:local docker/runner
```

The [publishing workflow](https://github.com/kubb-labs/kubb/blob/main/.github/workflows/docker-runner.yml) smoke-tests the image and publishes it
for Linux amd64 and arm64. Publishing uses the `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` Actions secrets
with write access to `kubblabs/kubb-runner`.

## License

[MIT](https://github.com/kubb-labs/kubb/blob/main/docker/runner/LICENSE)
