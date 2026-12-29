# Kubb Runner

The Kubb Runner runs [Kubb](https://kubb.dev) on your own machine and connects it to
[Kubb Studio](https://kubb.studio). Studio sends the job, and the runner generates the code. Your OpenAPI
spec and generated files stay on your infrastructure.

## Get started

1. Start the runner:

   ```bash
   docker run --rm --name kubb-runner \
     -p 3000:3000 \
     -v runner_kv:/home/kubb/.kubb/cache \
     kubblabs/kubb-runner
   ```

2. Read the logs. On its first start the runner prints a URL and a code.
3. Open the URL as a Studio admin and approve the code.

The runner is now listed in Studio. The `runner_kv` volume keeps the pairing, so a restart reconnects
without a new code. Press `Ctrl+C` to stop the runner. `--rm` removes the container, so you can start it
again under the same name.

## Use your own project

The image ships a sample config and spec in `/kubb/runner/data`. Mount your own files over them:

```bash
docker run --rm --name kubb-runner \
  -p 3000:3000 \
  -e KUBB_RUNNER_ALLOW_WRITE=true \
  -v runner_kv:/home/kubb/.kubb/cache \
  -v runner_data:/kubb/runner/data \
  -v ./kubb.config.ts:/kubb/runner/data/kubb.config.ts \
  -v ./openapi.yaml:/kubb/runner/data/openapi.yaml \
  -v ./src:/kubb/runner/data/src \
  kubblabs/kubb-runner
```

The spec file name must match `input` in `kubb.config.ts`. The shipped config uses `./openapi.yaml`.

Two of these mounts keep data that `--rm` would otherwise delete with the container:

- `runner_data` keeps the project folder, with the plugins you install from Studio.
- `./src` puts the generated files on your machine. The shipped config writes to `./src/gen`. Mount `./src`,
  not `./src/gen`: `output.clean` replaces the `gen` folder on every run.

The runner writes as user ID 1000. Create `./src` before the first run, and on Linux give that user write
access, for example with `mkdir -p src && sudo chown 1000:1000 src`. Docker creates a missing folder as
`root`, and the runner then cannot write to it.

The image starts with an empty plugin list. A config that imports a plugin the image does not have fails to
load, so install the plugins first:

- To install from Studio, run the command above without the `kubb.config.ts` mount, set
  `KUBB_RUNNER_ALLOW_ADD=true`, and add the plugins in Studio.
  The `runner_data` volume keeps them, so you can mount your config on the next start.
- To install in your own image, build an image from `kubblabs/kubb-runner` that installs the plugins in
  `/kubb/runner/data`, then mount your config. Run that image with a new volume name instead of
  `runner_data`: a volume that already holds a project hides the plugins in the image.

## Docker Compose

```yaml
services:
  runner:
    image: kubblabs/kubb-runner:latest
    environment:
      KUBB_RUNNER_ALLOW_WRITE: 'true'
    ports:
      - '3000:3000'
    volumes:
      - runner_kv:/home/kubb/.kubb/cache
      - runner_data:/kubb/runner/data
      - ./src:/kubb/runner/data/src
    read_only: true
    tmpfs:
      - /tmp
      - /home/kubb/.npm:uid=1000,gid=1000
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    restart: unless-stopped

volumes:
  runner_kv:
  runner_data:
```

## Limit the container

Studio picks the job, so limit what the container can do. The Compose file above sets these limits:

| Setting                                      | Effect                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| `read_only: true`                            | The runner writes only to the volumes and the `tmpfs` folders.                       |
| `tmpfs`                                      | Keeps temporary files and the npm cache in memory. `kubb add` needs both.            |
| `cap_drop: ALL` and `no-new-privileges:true` | The runner and the commands it starts hold no root capabilities and cannot gain any. |

With `docker run`, pass the same limits as flags:

```bash
docker run --rm --name kubb-runner \
  -p 3000:3000 \
  -v runner_kv:/home/kubb/.kubb/cache \
  -v runner_data:/kubb/runner/data \
  --read-only --tmpfs /tmp --tmpfs /home/kubb/.npm:uid=1000,gid=1000 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  kubblabs/kubb-runner
```

The runner checks which files and hosts a spec may read, as
[Security](https://kubb.dev/docs/6.x/reference/security) describes. That check does not cover your config,
your plugins, or the commands they run. To limit those too, restrict the network of the container, for
example with a firewall. The runner needs to reach these hosts:

- Your Studio host and its `api.` subdomain, by default `kubb.studio` and `api.kubb.studio`.
- The hosts of your spec.
- `registry.npmjs.org` and `kubb.dev`, to add or update plugins.

## Environment variables

Set a variable with `-e NAME=value`, with `--env-file .env`, or under `environment` in Compose.

### Connection

| Variable             | Default               | Description                                                                 |
| -------------------- | --------------------- | --------------------------------------------------------------------------- |
| `PORT`               | `3000`                | Port the health endpoint listens on inside the container.                   |
| `HOST`               | `0.0.0.0`             | Address the health endpoint binds to.                                       |
| `KUBB_STUDIO_URL`    | `https://kubb.studio` | Kubb Studio instance to connect to.                                         |
| `KUBB_RUNNER_SECRET` | _(generated)_         | Fixed machine id. Pairing again after losing the volume reuses this runner. |

### Permissions

Every permission is off by default. Set a variable to `true` to grant it.

| Variable                        | Lets Studio                                           |
| ------------------------------- | ----------------------------------------------------- |
| `KUBB_RUNNER_ALLOW_WRITE`       | Write generated files to disk.                        |
| `KUBB_RUNNER_ALLOW_READ`        | Read generated files.                                 |
| `KUBB_RUNNER_ALLOW_READ_INPUT`  | Read the parsed input spec.                           |
| `KUBB_RUNNER_ALLOW_CONFIG_EDIT` | Change plugin options in your config.                 |
| `KUBB_RUNNER_ALLOW_INPUT_EDIT`  | Save the input spec it sends and point `input` at it. |
| `KUBB_RUNNER_ALLOW_ADD`         | Add plugins with `kubb add`.                          |
| `KUBB_RUNNER_ALLOW_UPDATE`      | Update installed plugins with `kubb update`.          |
| `KUBB_RUNNER_ALLOW_REMOVE`      | Remove plugins with `kubb remove`.                    |
| `KUBB_RUNNER_ALLOW_EXEC`        | Run the formatter, linter, and `output.postGenerate`. |

### Advanced

| Variable                         | Default             | Description                                                                       |
| -------------------------------- | ------------------- | --------------------------------------------------------------------------------- |
| `KUBB_RUNNER_ROOT`               | `/kubb/runner/data` | Project folder the runner generates in.                                           |
| `KUBB_RUNNER_CONFIG`             | `kubb.config.ts`    | Path of the Kubb config. A relative path resolves from `KUBB_RUNNER_ROOT`.        |
| `KUBB_RUNNER_MAX_CONCURRENT`     | `1`                 | Number of runner processes to start.                                              |
| `KUBB_RUNNER_RETRY_TIMEOUT`      | `30000`             | Longest wait between reconnect attempts, in milliseconds.                         |
| `KUBB_RUNNER_HEARTBEAT_INTERVAL` | `30000`             | Time between heartbeats to Studio, in milliseconds.                               |
| `KUBB_RUNNER_MAX_GENERATIONS`    | `8`                 | Number of past generations the runner keeps.                                      |
| `KUBB_RUNNER_MAX_GENERATIONS_MB` | `100`               | Total size the kept generations may reach, in megabytes.                          |
| `KUBB_RUNNER_HEARTBEAT_URL`      | _(unset)_           | URL the runner pings every 5 minutes, for an uptime monitor.                      |
| `KUBB_RUNNER_TOKEN`              | _(unset)_           | Token Studio issued ahead of time. The runner skips pairing and connects with it. |
| `KUBB_RUNNER_SLUG`               | _(unset)_           | Slug of the runner that `KUBB_RUNNER_TOKEN` belongs to, shown in the logs.        |

Treat `KUBB_RUNNER_SECRET` and `KUBB_RUNNER_TOKEN` as passwords. Keep them in a `.env` file or a secret
store, never in a committed file.

## Health check

`GET /api/health` on the published port answers `200` with the runner version while the runner is up.

## Tags

- `latest` is the newest image built from the `main` branch.
- A Kubb version, such as `5.30.1`, is the image released with that version.
- `main`, `alpha`, and `beta` follow those branches, and `<branch>-<sha>` pins one commit.

The same image is on GitHub Container Registry as `ghcr.io/kubb-labs/kubb-runner`.

## Links

- [Kubb Studio docs](https://kubb.studio/docs/runners/connect-a-project)
- [Source](https://github.com/kubb-labs/kubb/tree/main/docker/runner)
- [Report a bug or request a feature](https://github.com/kubb-labs/kubb/issues)

## License

[MIT](https://github.com/kubb-labs/kubb/blob/main/docker/runner/LICENSE)
