# AGENTS.md

Kubb is a code-generation toolkit for generating TypeScript, React-Query, Zod, Faker.js, MSW and more from OpenAPI specifications. It uses a plugin-based architecture with an Abstract Syntax Tree (AST) layer.

## High-level architecture

Kubb is built from:

- Core engine (`@kubb/core`) runs the plugin system and orchestrates code generation
- Authoring kit (`@kubb/kit`, reached through the `kubb/kit` subpath) bundles the helpers for building plugins, generators, adapters, resolvers, and renderers
- Adapters (`@kubb/adapter-oas`) transform OpenAPI specs into an AST
- Renderers and utilities turn the AST into code
- The CLI is the entry point for code generation

## Code architecture

Kubb is written so it can be ported to Rust, Go, or Python later, the way TypeScript was ported to Go. Each rule maps to a struct with methods, a trait, or an enum.

- **Service:** state plus behavior is a `class` with `#private` fields, dependencies passed in one options object to the constructor, and an exported `createX(options)` factory that returns `new X(options)`. Callers use the factory, not `new`. A class private to its module may skip the factory.
- **No inheritance.** Use `implements` against a small interface, never `extends`. Error classes and the RPC base class Studio's library requires are the only exceptions.
- **Data:** AST nodes, config, and results are plain records with a `kind` (or `type`) discriminator, built by `createX()` factories. No methods, no classes, and every value survives `JSON.stringify`. Store references as names or IDs, not parent pointers.
- **AST:** node types, `nodeKinds`, visitor keys, and the simple factories are generated from `packages/ast/schema/ast.json` with `pnpm --filter @kubb/ast generate`. Edit the schema, not `src/generated/`.
- **Explicit context.** A callback gets its context as the `ctx` argument. Do not read context from `this` or from a global store such as `AsyncLocalStorage`. Resolver methods are the exception: there `this` is the resolver itself.
- **No closures that hold state.** A factory that keeps a mutable variable in a closure becomes a class. Methods a caller may detach or spread are arrow-function fields.
- **Exhaustive switches.** A `switch` over a `kind` ends with a `never` check, so a new kind fails to compile until every consumer handles it.
- **Errors as values** at boundaries: return diagnostics (`safeBuild()`, `Diagnostics`) and throw only for bugs and for the hook errors the driver catches.
- **Output as data.** A template returns `FileNode` data. JSX is a TypeScript-only layer that renders to `FileNode`.

## Project structure and commands

The full folder structure, repository setup, and commands live in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Repository setup

| Aspect          | Choice                      |
| --------------- | --------------------------- |
| Monorepo        | pnpm workspaces + Turborepo |
| Module system   | ESM-only (`type: "module"`) |
| Node version    | 22                          |
| Package manager | pnpm 11+                    |
| Linter          | oxlint                      |
| Formatter       | oxfmt                       |
| Bundler         | tsdown                      |
| Tests           | Vitest                      |
| Versioning      | Changesets                  |
| CI/CD           | GitHub Actions              |

## Plugin ecosystem

Plugins are maintained in a separate monorepo at [kubb-labs/plugins](https://github.com/kubb-labs/plugins). Each extension ships its metadata in `kubb-extension.json` and its docs in `packages/<name>/docs/`. The registry reads both from the npm tarball, and [kubb.dev](https://kubb.dev) renders them at `/extensions/kubb-labs/<name>`.

- `docs/overview.md` is required. `docs/options.md` and `docs/guides/<id>.md` are optional.
- Every file starts with a `# Title` line. The paragraph after it is the description. Use no frontmatter or raw HTML, and write links as absolute `https://` URLs.
- `overview.md` has no install commands. kubb.dev renders installation and dependencies from the manifest.

When an extension's options change here, update its `docs/options.md` in the same PR.

## Kubb Studio

`@kubb/studio` holds only the connection between Kubb Studio and a runner: `kubb studio`, MCP, and the Docker runner. That covers pairing, the socket and its wire types, the commands Studio calls on an agent, and the checks that must run where Kubb runs, such as permissions and output path limits.

- Logic that turns what a runner sends into a Studio feature, such as diffs or code index lookups, belongs in [kubb-labs/platform](https://github.com/kubb-labs/platform). It ships with a Studio deploy and stays closed source.
- The agent sends raw facts. Keep work on the agent only when it needs the user's machine: the config, the plugins, the parser, or the adapter.
- CI builds live in `@kubb/build` (`packages/build`). Its `createBuild()` returns a build that generates, packs, and publishes, and brings the tsdown it packs with. `kubb studio build` loads it from the project. It is an optional peer of the CLI, so a project that publishes builds installs it.
- The Docker runner lives in `docker/runner/` and ships as `kubblabs/kubb-runner`. Its sample config starts with an empty plugin list.
- The browser sandbox lives in `sandbox/`: the machine Studio restores in a tab with Unkernel. Its project also starts with an empty plugin list, and its runner lets Studio add extensions. [sandbox/README.md](sandbox/README.md) covers the build. `@kubb/sandbox` in `packages/sandbox` restores it in the page, from the folder of its own version. It calls `serveRunner` and `lineTransport` from `@kubb/studio`, so check `sandbox/project/runner.mjs` and `sandbox/client.mjs` when the runner API changes.
- A stable release publishes the npm packages, the runner image, and the sandbox with the same Kubb version, in `release.yml`.
- The `kubb` CLI and kubb-labs/platform are the only consumers, so `@kubb/studio` can break its API. Update both in the same change.

## Docs

The Kubb core docs live in [docs/](docs), and [kubb.dev](https://kubb.dev) renders them from `main` at `/docs/5.x/`. When a change here alters behavior the docs describe, such as a CLI flag, a config option, or a `kubb/kit` API, update the page in the same PR. [docs/README.md](docs/README.md) has the layout, the sidebar rules, and the writing guidelines.

- Each page sits in one [Diátaxis](https://diataxis.fr) quadrant: `5.x/tutorials/` teaches by doing, `5.x/how-to/` gets one task done, `5.x/reference/` states facts, and the explanation pages in `5.x/introduction/` (`architecture.md` and `comparison.md`) build understanding. Keep them apart.
- Options every generator plugin shares (`output`, `group`, `include`, `exclude`, `override`, `resolver`, `macros`) are documented once in `docs/5.x/reference/plugin-options.md`.
- `docs/5.x/changelog.md` is written by hand. In each release, add one line per user-facing change with its PR link.
- Blog posts live in [kubb-labs/platform](https://github.com/kubb-labs/platform) under `apps/kubb.dev/content/blog/`.

## How agents read this repo

`AGENTS.md` is the canonical instruction file. Local skills live in `.agents/skills/` (open
`SKILL.md` format, cross-provider). Shared skills, convention rules, `/create-pr`,
`/create-changeset`, `/create-branch`, `/create-issue`, the `code-reviewer` subagent, and the
`house` output style come from the `agents` plugin
([stijnvanhulle/agents](https://github.com/stijnvanhulle/agents)). Claude Code loads it from
this repo's `.claude/settings.json`. Install `agents@stijnvanhulle` for Cursor and Codex.
