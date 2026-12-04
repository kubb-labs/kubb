---
layout: doc
title: kubb mcp - Start the Kubb MCP server
description: The mcp command starts a stdio Model Context Protocol server with two tools, kubb_generate and kubb_validate, and each tool's parameters.
outline:
  - 2
  - 3
order: 9
navigation:
  title: kubb mcp
  icon: i-simple-icons-modelcontextprotocol
---

# kubb mcp

`kubb mcp` starts a [Model Context Protocol](https://modelcontextprotocol.io/) server, so your AI client can validate a spec and generate code. It takes no options. [Set up the MCP server](/docs/5.x/ai/mcp) shows how to add it to Claude Code, Cursor, VS Code, and other clients.

> [!WARNING]
> This feature is under active development. Use it with caution and expect breaking changes.

::terminal
---

command: kubb mcp
output:

- ⏳ Starting MCP server...
- This feature is still under development, use with caution

---

::

The server uses the stdio transport, so the client starts it as a local process. Its own messages go to stderr, since stdout carries the protocol.

## Tools

The server has two tools. Each is named after its CLI command with a `kubb_` prefix, so the names stay unique next to the tools of other servers.

| Tool                              | What it does                                      | Writes                          |
| --------------------------------- | ------------------------------------------------- | ------------------------------- |
| [`kubb_generate`](#kubb-generate) | Runs the Kubb pipeline from the project's config. | Yes, overwrites generated files |
| [`kubb_validate`](#kubb-validate) | Validates an OpenAPI or Swagger document.         | No                              |

For everything else, your agent runs the `kubb` CLI, such as `kubb init`, `kubb add`, or `kubb generate --diff`. Run history, lookup in generated code, and multiple agents are in the Kubb Studio MCP server. See [`kubb studio`](/docs/5.x/reference/commands/studio) to connect it.

### Annotations {#annotations}

Every tool sets the MCP [tool annotations](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), so a client can run `kubb_validate` without asking and confirm `kubb_generate`.

| Tool            | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| --------------- | -------------- | ----------------- | ---------------- | --------------- |
| `kubb_generate` | `false`        | `true`            | `true`           | `true`          |
| `kubb_validate` | `true`         |                   | `true`           | `true`          |

`kubb_generate` is destructive because it overwrites generated files and, with `output.clean`, empties the output folder first. `openWorldHint` is `true` because both tools can fetch a spec URL.

### Output size {#output-size}

`kubb_generate` returns 30,000 characters of text at most, which stays under the 10,000 tokens at which Claude Code warns about a tool response. Longer output is cut at a line break and ends with a notice, which counts toward the limit:

```text
[Output cut: showing the first 29712 of 412090 characters.]
```

### `kubb_generate` {#kubb-generate}

Runs the Kubb pipeline and returns the summary `kubb generate` prints: the files it generated, then how many it added, modified, and deleted, with the lines they gained and lost. Warnings and diagnostics follow. On failure, each diagnostic comes with its code, fix, and docs link. A config that exports an array runs its first entry.

While it runs, a client that asks for progress gets one step for each plugin, such as `plugin-ts completed in 14ms`, and one for writing the files. Claude Code shows the latest step under the tool call, and gets the summary in color.

::field-group

:::field{name="configPath" type="string"}
Path to a `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, or `.cjs` config file inside the [working directory](#working-directory). Without it, the server searches the way `kubb generate` does.
:::

:::field{name="inputPath" type="string"}
Spec path inside the [working directory](#working-directory), or an `http:` or `https:` URL on a public host. Overrides the config's `input`.
:::

:::field{name="outputPath" type="string"}
Output folder. Overrides the config's `output.path`.
:::

:::field{name="logLevel" type="'silent' | 'info' | 'verbose'"}
Passed to a config that exports a function. Default: `info`.
:::

::

### `kubb_validate` {#kubb-validate}

Validates an OpenAPI or Swagger document with the bundled OpenAPI adapter. It does not read the config, and it writes nothing. The spec must be a file inside the [working directory](#working-directory) or a URL on a public host. A `$ref` may read local files only inside the working directory, and fetch URLs only on public hosts.

::field-group

:::field{name="inputPath" type="string" required}
Path inside the [working directory](#working-directory), or `http:` or `https:` URL on a public host, of the spec.
:::

::

## Working directory

The server runs in the folder the client starts it in:

- `kubb_generate` looks for the config there, then in each parent folder.
- `kubb_generate` and `kubb_validate` reject a git `inputPath`, and a local `inputPath` outside that folder. An `http:` or `https:` `inputPath` is fetched from public hosts only, so `localhost`, a private network address, or a cloud metadata address fails.
- `kubb_generate` and `kubb_validate` read every spec with the same limits, including the `input` a config names: the spec and its `$ref` URLs come from public hosts only, and a `$ref` reads local files only inside that folder.
- `kubb_generate` rejects a `configPath` or `outputPath` outside that folder, and a config whose own `input` is a git input or a path outside it. The checks follow symlinks, and resolve `outputPath` and `inputPath` from the config's `root`.
- `kubb_generate` also rejects a config whose own `output.path` is outside that folder, since `output.clean` empties it.

When the server cannot find your config, see [Start it in your project](/docs/5.x/ai/mcp#working-directory).
