---
'@kubb/cli': minor
'unplugin-kubb': patch
---

Fix CLI and unplugin issues from the tech-debt audit.

- `kubb init --yes` no longer overwrites an existing `kubb.config.ts`. Pass the new `--force` flag to overwrite it.
- A canceled `kubb init` exits with code 1 instead of 0.
- Every command prints a failure once, with its diagnostic code and help.
- `kubb studio snapshot` stops with "Pass --id" when the CI leaves out the repository or the run, instead of sharing an id with other projects.
- `kubb studio status` shows the permissions saved for the project when you run it from a subfolder.
- `kubb add` installs nothing when it cannot read the config.
- `kubb validate` warns when a config it found does not load, and when the spec reads a file the built-in deny list covers.
- `kubb generate` runs the reporters of every config in a multi-config file.
- `kubb generate` rebuilds when the config imports a relative module, since `kubb-lock.json` cannot see its changes.
- The telemetry notice links the telemetry page and says what Kubb sends.
- `unplugin-kubb` warns at the start when `kubb.config.ts` exists but does not load, and lists `@rspack/core` as an optional peer dependency.
