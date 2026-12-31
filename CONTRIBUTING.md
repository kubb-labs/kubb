# Contributing to Kubb

We welcome contributions that help improve Kubb. A few ways to get involved:

- Found a bug? File it in the [issue tracker](https://github.com/kubb-labs/kubb/issues).
- Have an idea to improve Kubb? [Open an issue](https://github.com/kubb-labs/kubb/issues/new) to share it.
- Need help? Ask the community on [Discord](https://discord.gg/shfBFeczrm).

Please read and follow our [Code of Conduct](https://github.com/kubb-labs/.github/blob/main/CODE_OF_CONDUCT.md). Be respectful and open-minded, search the [issue tracker](https://github.com/kubb-labs/kubb/issues) before opening a PR, and for opinion-driven changes open an issue first.

Read our [AI Contribution Policy](./AI_POLICY.md) before you use AI tools to contribute.

## Prerequisites

- Node.js 24 (24.11 or later), or 26 and later. Kubb also runs on 25, but its build tools do not support that version
- pnpm 11 or newer. The repo pins a version in `packageManager`, so the easiest way to match it is `corepack enable` and let Corepack pick the right pnpm
- Git

## Getting started

Fork the repo, then clone your fork and install:

```bash
gh repo fork kubb-labs/kubb --clone   # or: git clone https://github.com/kubb-labs/kubb.git
cd kubb
pnpm install
pnpm build
```

`pnpm build` compiles every package with tsdown. Run it once after install so local packages resolve each other, and again after you change package source.

## The Kubb ecosystem

Kubb spans a few repositories. Knowing where code lives saves time:

- [kubb-labs/kubb](https://github.com/kubb-labs/kubb) (this repo) is the core. It holds the engine that runs the plugin system, the OpenAPI adapter, the AST and JSX components, and the CLI. Work here on generation internals, plugin APIs, or the command line.
- [kubb-labs/plugins](https://github.com/kubb-labs/plugins) holds the official plugins (TypeScript, client, React Query, Vue Query, SWR, Zod, Faker, MSW, Cypress, ReDoc, MCP) and a runnable example per plugin. Work here on a specific generator or to add a new plugin.
- [kubb-labs/platform](https://github.com/kubb-labs/platform) holds the kubb.dev site, its blog, and Kubb Studio. kubb.dev renders the docs from this repo's `docs/` folder.

## What is inside this repo

```
kubb/
├── packages/                # Published npm packages
│   ├── kubb/                # Main package, re-exports the public APIs
│   ├── core/                # Plugin system and code generation orchestration
│   ├── kit/                 # Authoring toolkit re-exported through kubb/kit (defineExtension, ast, factories)
│   ├── ast/                 # Spec-agnostic AST layer (nodes, visitors, factories)
│   ├── adapter-oas/         # OpenAPI/Swagger adapter (OAS to AST)
│   ├── schema-json/         # JSON Schema converter (schemas to AST), experimental
│   ├── renderer-jsx/        # JSX runtime and components for templates
│   ├── cli/                 # Command-line interface (kubb init, kubb generate)
│   ├── studio/              # kubb studio and its connection to Kubb Studio
│   ├── build/               # Packs the generated output for kubb studio build
│   ├── sandbox/             # Restores Kubb Studio's browser sandbox in a browser tab
│   └── unplugin-kubb/       # Bundler integration (Vite, Nuxt, Astro, webpack)
├── internals/               # Private workspace packages, not published
│   ├── changelog/           # Changelog format for Changesets
│   └── utils/               # Helpers shared by the packages
├── docker/runner/           # Source and image for the self-hosted Docker runner
├── sandbox/                 # Builds the machine that packages/sandbox restores
├── configs/                 # Shared build and test configuration
├── docs/                    # The kubb.dev docs (see docs/README.md)
└── assets/                  # The Kubb logo
```

## Tech stack

| Tool                                                   | Purpose                             |
| ------------------------------------------------------ | ----------------------------------- |
| [TypeScript](https://www.typescriptlang.org/)          | Primary language (strict, ESM only) |
| [pnpm](https://pnpm.io/)                               | Package manager with workspaces     |
| [Turborepo](https://turbo.build/)                      | Monorepo task runner                |
| [tsdown](https://github.com/sxzz/tsdown)               | Bundler and `.d.ts` generation      |
| [Vitest](https://vitest.dev/)                          | Testing                             |
| [oxlint](https://oxc.rs/docs/guide/usage/linter.html)  | Linter                              |
| [oxfmt](https://github.com/oxc-project/oxfmt)          | Formatter                           |
| [Changesets](https://github.com/changesets/changesets) | Versioning and changelogs           |
| [GitHub Actions](https://github.com/features/actions)  | CI/CD                               |

## Commands

```bash
pnpm build          # Build all packages with tsdown
pnpm clean          # Remove build artifacts
pnpm test           # Run tests once
pnpm test:watch     # Run tests in watch mode
pnpm typecheck      # Type-check all packages
pnpm lint           # Lint with oxlint
pnpm lint:fix       # Lint and auto-fix, warnings in files you did not change too
pnpm format         # Format with oxfmt
pnpm changeset      # Create a changeset
pnpm upgrade        # Bump dependencies with taze
```

To run a single package's tests, point Vitest at its folder:

```bash
pnpm vitest run --config ./configs/vitest.config.ts packages/core
pnpm vitest run --config ./configs/vitest.config.ts -u packages/core   # update snapshots
```

### Tests

Keep tests that cover user-facing behavior, regressions, or complex logic. Avoid redundant tests.

## Development workflow

1. Create a branch from `main`.
2. Make your change, with tests for new behavior.
3. Build and verify locally with `pnpm build && pnpm typecheck && pnpm test`.
4. Format and lint with `pnpm format && pnpm lint`. [oxlint.config.ts](oxlint.config.ts) holds the code rules, and [AGENTS.md](AGENTS.md#code-rules) the ones lint cannot check.

## Opening a pull request

1. Run the full check locally first:

   ```bash
   pnpm format && pnpm lint
   pnpm typecheck
   pnpm test
   ```

2. Add a changeset for any change that affects a published package (see below).
3. Commit with [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `perf:`.
4. Push your branch and open a PR against `main`, then fill out the template.

### Changesets

Changesets drive versioning and the changelog. When your change affects a published package, run:

```bash
pnpm changeset
```

Pick the packages you changed, choose the bump (patch for fixes, minor for features, major for breaking changes), and write a short summary aimed at users. Commit the generated file under `.changeset/`. Docs-only or internal changes that touch no published package do not need one.

## Releasing

Maintainers only, once a changeset merges. Merging a changeset queues or updates the automatic "Version Packages" PR. Merging that PR runs the release job, which stages every changed package with `pnpm stage publish` (npm's staged publishing). Nothing is installable until a maintainer approves it.

To approve a release:

1. A maintainer with npm publish access and 2FA runs `npm stage approve` (or approves on npmjs.com) for each staged package.
2. The same maintainer approves the `promote` job's environment review in the Actions tab.
3. `promote` verifies the versions are live on npm, tags them, creates a GitHub Release, then triggers the Discord announcement. Add the release to `docs/6.x/changelog.md` by hand.

To reject a bad version instead, run `npm stage reject`. Nothing downstream fires.

Every package here shares one version (the `fixed` group in `.changeset/config.json`), so a release is one combined GitHub Release tagged with `kubb`'s own tag. The `release` and `promote` steps come from the shared [kubb-labs/config](https://github.com/kubb-labs/config) actions (`.github/actions/release` and `.github/actions/promote`). [kubb-labs/plugins](https://github.com/kubb-labs/plugins) uses the same `promote` action but versions independently and releases per package instead, switched by the `release-mode` input.

Manage `promote`'s environment reviewers under the repo's Settings > Environments > `npm-release-approval` on GitHub, separate from npm's own settings.

### v6 beta

`main` holds v6 in changesets' [pre mode](https://github.com/changesets/changesets/blob/main/docs/prereleases.md) (`.changeset/pre.json`). The "Version Packages" PR bumps to `6.0.0-beta.<n>`, and npm gets it under the `beta` tag, so `latest` stays on v5. A beta does not publish the sandbox or update Studio, and the runner image's `latest` tag stays on v5.

To fix a bug in v5:

1. Open a pull request against the `v5` branch, with a changeset. Its "Version Packages" PR releases the next 5.x under `latest`.
2. When v6 has the bug too, or `docs/5.x` changed, bring the commit to `main` in a second pull request with `git cherry-pick -x <commit>`. Don't merge the whole `v5` branch, since its versions and changelogs would conflict. kubb.dev reads `docs/5.x` from `main`.

To release v6 as stable, run `pnpm changeset pre exit`, commit it, and merge the next "Version Packages" PR.

### Canary

Canary is the exception: every push to `main` publishes a `0.0.0-canary-<timestamp>` under the `canary` tag directly, unstaged, so canary installs stay automatic.
