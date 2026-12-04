# Kubb Claude Code plugin

Kubb turns your API spec into type-safe code. From an OpenAPI spec it generates TypeScript types,
Zod schemas, Axios and fetch clients, React Query and Vue Query hooks, Faker mocks and more,
without leaving Claude Code.

## What you get

Slash commands that run the Kubb CLI:

- `/kubb:init [input] [output] [plugins]` scaffolds `kubb.config.ts` and installs plugins.
- `/kubb:generate [input]` runs code generation and reports what changed.
- `/kubb:validate <spec>` validates an OpenAPI or Swagger spec.

A `config` skill teaches Claude how to write `kubb.config.ts` and pick the right
`@kubb/plugin-*` packages, and an `output` skill teaches it how to import and use the generated
types, clients, hooks, schemas and mocks. A `kubb-expert` agent handles whole "add Kubb to my
project" tasks from spec to generated code. The plugin also wires in the
[Kubb MCP server](https://www.npmjs.com/package/@kubb/mcp) (`kubb mcp`) for conversational
generation when you would rather chat than run a command.

## Requirements

The plugin requires Kubb v5 or higher, since it targets the v5 CLI and the built-in MCP server.

The commands run `npx kubb`, so install Kubb yourself, in the project or globally:

```bash
npm install -D kubb   # in the project
npm install -g kubb   # or globally
```

The MCP server starts with `npx --no-install kubb mcp`, so it also needs `kubb` installed in the project or globally.

A `SessionStart` hook checks for `kubb` when a session starts in a project that has a Kubb config
or a `kubb` dependency, and warns you when it is missing, so you can install it before running a
command. Other projects get no warning. It never installs anything for you.

Add `@kubb/adapter-oas` if you want `kubb validate`, and `kubb init` installs the
`@kubb/plugin-*` packages you select.

## Install

```bash
# add this repo as a marketplace, then install the plugin
/plugin marketplace add kubb-labs/kubb
/plugin install kubb@kubb
```

To try it locally before publishing:

```bash
claude --plugin-dir ./tools/claude
```

## Usage

```text
/kubb:init ./petstore.yaml
```

Claude asks which outputs you want, scaffolds `kubb.config.ts`, and installs the packages. Run
`/kubb:validate` first to check the spec, then `/kubb:generate` to re-run codegen whenever the
spec changes.

Learn more at [kubb.dev](https://kubb.dev).
