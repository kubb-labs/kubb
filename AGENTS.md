# AGENTS.md

Kubb is a code-generation toolkit for generating TypeScript, React-Query, Zod, Faker.js, MSW and more from OpenAPI specifications. It uses a plugin-based architecture with an Abstract Syntax Tree (AST) layer.

## High-level architecture

Kubb is built from:

- Core engine (`@kubb/core`) runs the plugin system and orchestrates code generation
- Authoring kit (`@kubb/kit`, reached through the `kubb/kit` subpath) bundles the helpers for building plugins, templates, adapters, and resolvers
- Adapters (`@kubb/adapter-oas`) transform OpenAPI specs into an AST
- Templates return JSX or `FileNode`s, and core prints them as TypeScript
- The CLI is the entry point for code generation

## Project structure and commands

The folder structure, setup, tools, and commands live in [CONTRIBUTING.md](CONTRIBUTING.md).

## Code rules

`pnpm lint` checks the code rules, and [oxlint.config.ts](oxlint.config.ts) is the only place that lists them: code style, types, file and folder names, package order, and what sits at the root of `src`. Some rules are still warnings, so add no new ones. A new package goes in `layers` there, and a new subpath in `rootFiles`.

Avoid `// oxlint-disable-next-line`. When a rule reports, change the code until it passes, such as passing one object to a function with too many parameters. Use the comment only when no change to our code can satisfy the rule, such as a default export that another package imports, and give the reason: `// oxlint-disable-next-line <rule> -- <reason>`. Do not turn the rule off in `oxlint.config.ts`. Remove the comment when the rule stops reporting there, because lint fails on a disable comment that hides nothing.

Lint checks these only in part, or not at all:

- A folder is singular for a domain, such as `resolver/`, and plural for a set, such as `macros/`.
- Folders inside a package import in one direction. Lint checks that only in `packages/adapter-oas`.
- Shared code has at least two users.
- Tests sit next to the code they test.

## CLI commands

The `kubb` commands are built with [Gunshi](https://gunshi.dev). Before writing Gunshi code, read `packages/cli/node_modules/gunshi/AGENTS.md` completely. It matches the installed version.

- A command that prints a result spreads `jsonArgs` into its `args` and returns an object keyed by a noun, such as `{ validation }`. Its runner prints nothing when `json` is set. A failed check is a result with `status: 'failed'` and an exit code, not a thrown error.
- A wrong value is an argument error: check it in `args`, with an `enum` or a `parse` function. A failure the command expects is a `CommandError` with a snake_case `code`.
- `kubb studio build` and `kubb studio push` keep a `json` flag of their own, since pipelines read their output.

## Vocabulary

One word per concept, in code, comments, docs, and changesets. The table is the rule for new names. Older names that break it stay until a PR renames them, so do not copy them.

| Word          | Means                                                                                                                                                                                                                                                                                           | Do not use it for                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| generation    | One engine run: `kubb generate`, `kubb.generate()`, `GenerateResult`, and the events from `kubb:run:start` to `kubb:run:done`                                                                                                                                                                   | A Studio build                                                        |
| build         | A Studio build: what `createBuild()` from `@kubb/build` generates, packs, and publishes, and what `kubb studio build` uploads. Also compiling this repo: `pnpm build` and tsdown                                                                                                                | An engine run. Write "the generation fails", not "the build fails"    |
| extension     | A plugin or an adapter. `defineExtension({ kind })` defines one, `kubb-extension.json` describes one, and `kubb add` installs one                                                                                                                                                               | A plugin alone, when the sentence does not hold for an adapter        |
| plugin        | An extension with `kind: 'plugin'`. It generates files, and its package is named `plugin-*`                                                                                                                                                                                                     | An adapter                                                            |
| adapter       | An extension with `kind: 'adapter'`. It turns an input into the AST, and its package is named `adapter-*`                                                                                                                                                                                       | A plugin                                                              |
| resolver      | The one concept for names and paths: the `Resolver` class and the ready-made resolvers, such as `resolverCasedFile`. Both belong in a `resolver/` folder                                                                                                                                        | A second word or folder for the ready-made ones, such as `resolvers/` |
| testing       | Helper code for tests, in a `testing.ts` file, such as `projectConfig` in `packages/build/src/testing.ts`. `@kubb/core/testing` and `@kubb/core/internal/testing` are paths in `tsconfig.json` for this repo's tests, and are not published                                                     | Spec files. Other spellings: `__mocks__`, `__tests__`, `fixtures`.    |
| mocks         | As a folder name: spec files a test reads, in a `mocks/` folder, such as `packages/adapter-oas/mocks/openapi.yaml`                                                                                                                                                                              | Helper code. A new helper goes in `testing.ts`, not `mocks.ts`        |
| `Kubb` prefix | Nothing new inside `@kubb/*`. The package name already says Kubb, so a new type, function, or file has no prefix: `RunListener`, `GenerateResult`, `create-run.ts`. Exceptions that stay: `Kubb`, `createKubb`, `KubbOptions`, `KubbReactNode`, `KubbReactElement`, and the `kubb:` event names | New names such as `KubbRunListener` or `kubbRun.ts`                   |

## Plugin ecosystem

Plugins are maintained in a separate monorepo at [kubb-labs/plugins](https://github.com/kubb-labs/plugins). Each extension ships its metadata in `kubb-extension.json` and its docs in `packages/<name>/docs/`. The registry reads both from the npm tarball, and [kubb.dev](https://kubb.dev) renders them at `/extensions/kubb-labs/<name>`.

- `docs/overview.md` is required. `docs/options.md` and `docs/guides/<id>.md` are optional.
- Every file starts with a `# Title` line. The paragraph after it is the description. Use no frontmatter or raw HTML, and write links as absolute `https://` URLs.
- `overview.md` has no install commands. kubb.dev renders installation and dependencies from the manifest.

When an extension's options change here, update its `docs/options.md` in the same PR.

## Kubb Studio

`@kubb/studio` holds only the connection between Kubb Studio and a runner: `kubb studio`, MCP, and the Docker runner. That covers the `kubb studio` commands, pairing, the socket and its wire types, the commands Studio calls on an agent, and the checks that must run where Kubb runs, such as permissions and output path limits.

- Logic that turns what a runner sends into a Studio feature, such as diffs or code index lookups, belongs in [kubb-labs/platform](https://github.com/kubb-labs/platform). It ships with a Studio deploy and stays closed source.
- The agent sends raw facts. Keep work on the agent only when it needs the user's machine: the config, the plugins, or the adapter.
- The `kubb studio` commands live in `packages/studio/src/cli/commands`, one folder per command as in `packages/cli/src/commands`: `<name>/<name>.ts` exports `command` and `run-<name>.ts` exports `run`. The `build` command sits in `commands/builds/`, since fallow and `.gitignore` skip a folder named `build`. The CLI loads them from `@kubb/studio/cli` when someone runs `kubb studio`. Terminal output that other commands use too belongs in `@kubb/core/internal/terminal`.
- CI builds live in `@kubb/build` (`packages/build`). Its `createBuild()` returns a build that generates, packs, and publishes, and brings the tsdown it packs with. `kubb studio build` loads it from the project, so a project that publishes builds installs it.
- The Docker runner lives in `docker/runner/` and ships as `kubblabs/kubb-runner`. Its sample config starts with an empty plugin list.
- The browser sandbox lives in `sandbox/`: the machine Studio restores in a tab with Unkernel. Its project also starts with an empty plugin list, and its runner lets Studio add extensions. [sandbox/README.md](sandbox/README.md) covers the build. `@kubb/sandbox` in `packages/sandbox` restores it in the page, from the folder of its own version. It calls `serveRunner` and `lineTransport` from `@kubb/studio`, so check `sandbox/project/runner.js` and `sandbox/client.js` when the runner API changes.
- A stable release publishes the npm packages, the runner image, and the sandbox with the same Kubb version, in `release.yml`.
- The `kubb` CLI and kubb-labs/platform are the only consumers, so `@kubb/studio` can break its API. Update both in the same change.

## Docs

The Kubb core docs live in [docs/](docs), and [kubb.dev](https://kubb.dev) renders them from `main` at `/docs/6.x/`. When a change here alters behavior the docs describe, such as a CLI flag, a config option, or a `kubb/kit` API, update the page in the same PR. [docs/README.md](docs/README.md) has the layout, the sidebar rules, and the writing guidelines.

- Each page sits in one [Diátaxis](https://diataxis.fr) quadrant: `6.x/tutorials/` teaches by doing, `6.x/how-to/` gets one task done, `6.x/reference/` states facts, and the explanation pages in `6.x/introduction/` (`architecture.md` and `comparison.md`) build understanding. Keep them apart.
- Options every generator plugin shares (`output`, `group`, `include`, `exclude`, `override`, `resolver`, `macros`) are documented once in `docs/6.x/reference/plugin-options.md`.
- `docs/6.x/changelog.md` is written by hand. In each release, add one line per user-facing change with its PR link.
- Blog posts live in [kubb-labs/platform](https://github.com/kubb-labs/platform) under `apps/kubb.dev/content/blog/`.

## How agents read this repo

`AGENTS.md` is the canonical instruction file. Shared skills, convention rules, `/create-pr`,
`/create-changeset`, `/create-branch`, `/create-issue`, the `code-reviewer` subagent, and the
`house` output style come from the `agents` plugin
([stijnvanhulle/agents](https://github.com/stijnvanhulle/agents)). Claude Code loads it from
this repo's `.claude/settings.json`. Install `agents@stijnvanhulle` for Cursor and Codex.
