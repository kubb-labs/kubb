---
'@kubb/studio': minor
---

An agent can now run a generation as a dry run, and every run reports the versions that generated it.

- `GenerateInput.dryRun` generates into a temporary folder and writes nothing to the project, even with `--allow-write`. The result holds `changes`: each file the run would add, modify or delete on disk, with `linesAdded` and `linesRemoved`. `kubb-lock.json` recognizes a file the formatter already rewrote, as `kubb generate --dry-run` does. A dry run runs no formatter, linter or `output.postGenerate` command.
- `GenerateResult.versions` holds the Kubb release of the agent and the installed version of each Kubb package the config imports, such as `@kubb/plugin-ts`.
- An operation in the code index holds its OpenAPI `tags`.

An agent from before this release ignores `dryRun` and writes the files, so Kubb Studio sends it only to an agent on this release or later.
