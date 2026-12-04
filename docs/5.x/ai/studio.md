---
layout: doc
title: Connect Claude to Kubb Studio
description: Add the Kubb Studio MCP connector to Claude, Claude Code, or another MCP client to run Kubb on your agents, look up generated code, and revoke access.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Kubb Studio connector
  icon: i-iconoir-cube
---

# Connect Claude to Kubb Studio

The Kubb Studio connector is a remote [Model Context Protocol](https://modelcontextprotocol.io/) server at `https://mcp.kubb.studio/mcp`. With it, Claude starts a Kubb run on an agent you paired with [Kubb Studio](https://kubb.studio), reports which files changed, and answers where Kubb generated a schema or an operation.

Kubb still runs on your machine. The connector sends the request to your agent, and the agent generates from the `kubb.config.ts` in its own checkout.

> [!NOTE]
> This connector works with your Kubb Studio account. To run Kubb inside your editor without Studio, let your agent run the `kubb` CLI, which prints [agent output](/docs/5.x/reference/commands/generate#agent-output).

## Before you connect

You need:

- A [Kubb Studio](https://kubb.studio) account. It is free to start.
- A project with a `kubb.config.ts` and Kubb 5.30.1 or later. A dry run and a lookup by tag need Kubb 5.31.0.
- One agent paired with Studio. Run [`kubb studio`](/docs/5.x/integrations/studio) in the project, or let the client pair its own agent with [`kubb_studio_connect`](#tools).

## Add the connector {#connect}

::tabs

:::tabs-item{label="Claude"}

In Claude on the web or in the desktop app:

1. Open **Settings**, then **Connectors**.
2. Select **Add custom connector**.
3. Enter the URL `https://mcp.kubb.studio/mcp`. Leave the client ID and secret empty.

:::

:::tabs-item{label="Claude Code"}

Run this in your terminal, then run `/mcp` in Claude Code to sign in:

```shell [Terminal]
claude mcp add --transport http kubb-studio https://mcp.kubb.studio/mcp
```

:::

:::tabs-item{label="Other clients"}

Add `https://mcp.kubb.studio/mcp` as a remote MCP server over Streamable HTTP. The client needs OAuth 2.1 with a client metadata document or dynamic client registration.

:::

::

The client opens Kubb Studio in your browser on its first call. Sign in, pick the organization the client works in, review its [permissions](#permissions), and select **Approve**.

In Studio, **Settings**, **Organization**, **Integrations**, **Kubb Studio MCP** shows the same steps with copy buttons.

## Tools {#tools}

Each tool is named after the Kubb CLI command it runs, with a `kubb_studio_` prefix.

| Tool                         | What it does                                                                                                                                                                                       | Changes data |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `kubb_studio_generate`       | Starts a run on one of your agents. With `dryRun`, it previews the changes and writes nothing.                                                                                                     | Yes          |
| `kubb_studio_get_run`        | Waits for a run and returns its status, the changed files, and Kubb's diagnostics.                                                                                                                 | No           |
| `kubb_studio_lookup`         | Finds where Kubb generated a schema or an operation, and which operations use a schema. Also lists a route or a tag.                                                                               | No           |
| `kubb_studio_connect`        | Returns a one-time code, valid 5 minutes, so the client pairs a new agent in its own sandbox or on your machine.                                                                                   | Yes          |
| `kubb_studio_list_agents`    | Lists the agents the client may run, and whether each is online.                                                                                                                                   | No           |
| `kubb_studio_list_projects`  | Lists the projects of the organization, with their agents and newest run.                                                                                                                          | No           |
| `kubb_studio_list_runs`      | Lists past runs, with who started each and through which client.                                                                                                                                   | No           |
| `kubb_studio_list_snapshots` | Lists the organization's [snapshot packages](/docs/5.x/integrations/ci) that have not expired, with their install line.                                                                            | No           |
| `kubb_studio_config`         | Finds a plugin, adapter, or parser option, with its default, choices, and current value. With `set`, changes it in `kubb.config.ts`. With `input`, points the config at another public spec URL.   | Yes          |
| `kubb_studio_add`            | Installs up to three official extensions, such as `plugin-zod`, adds them to `kubb.config.ts`, and regenerates. Adds `plugin-fetch` when a plugin such as `plugin-react-query` has no HTTP client. | Yes          |
| `kubb_studio_remove`         | Removes up to three extensions from `kubb.config.ts`, uninstalls them, and regenerates. Extensions that ship with `kubb` stay.                                                                     | Yes          |
| `kubb_studio_update`         | Updates the named extensions, or every one, to the version the registry pins, and regenerates.                                                                                                     | Yes          |
| `kubb_studio_list`           | Lists the extensions installed on an agent, with the update the registry offers for each. With `query`, searches the registry for an extension to add.                                             | No           |

`kubb_studio_generate` overwrites the generated files in the agent's checkout. When a call names no agent, Claude asks you to pick the agent and approve the run first. It waits up to 50 seconds for the run to end, so the answer usually holds the changed files.

`kubb_studio_config`, `kubb_studio_add`, `kubb_studio_remove`, and `kubb_studio_update` work only on an agent the client paired itself with `kubb_studio_connect`. To change the config of an agent you paired with `kubb studio`, use the Studio editor or edit `kubb.config.ts`.

### Try it

```text [Claude]
Which of my Kubb agents are online?
Regenerate my API client with Kubb.
What would change in the generated code if I ran Kubb now?
Where did Kubb generate the Pet schema, and which operations use it?
Add Zod schemas and React Query hooks to my generated client.
Make int64 fields a number instead of a bigint.
```

Claude and the Claude desktop app show the result in a card: the run with its log and diff, the lookup with links to the Studio editor, or the list of agents, runs, or snapshots.

## Permissions {#permissions}

The approval page lists what the client asks for. One permission is required, and you can turn off each of the others before you approve.

| Permission       | Lets the client                                                                                                                | Default      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| `agent:generate` | Run generations on your agents.                                                                                                | On, required |
| `agent:create`   | Pair its own Kubb agents, then change their `kubb.config.ts` and add or remove plugins on them. They run only for that client. | On           |
| `agent:read`     | List your agents and projects, and see which agents are connected.                                                             | On           |
| `run:read`       | Read your runs: their results, history, and the index of the generated code.                                                   | On           |
| `snapshot:read`  | List the organization's snapshot packages.                                                                                     | On           |
| `offline_access` | Stay connected until you disconnect it.                                                                                        | On           |

A tool whose permission is off answers with an error that names the permission. To grant it later, connect the client again.

The client works in one organization and runs only your own agents, plus the agents it paired itself.

### What your agent shares

An agent's own [permissions](/docs/5.x/integrations/studio#permissions) decide what leaves your machine, whatever the client was granted:

- Without `--allow-read`, Studio gets file paths and hashes and no file content. A run has no diff, and a dry run is refused.
- With `--allow-read-ast`, Studio reads the spec as Kubb parsed it, even without `--allow-read`. Without it, the agent sends no code index, and `kubb_studio_lookup` answers how to turn it on.
- Without `--allow-write`, a run leaves your output folder unchanged.
- With `--allow-exec` and `--allow-write`, a run without errors also runs the formatter, the linter, and the commands in [`output.postGenerate`](/docs/5.x/reference/configuration#output-postgenerate).

An agent the client pairs with `kubb_studio_connect` starts with `--allow-write`, `--allow-read`, `--allow-read-ast`, `--allow-config-edit`, `--allow-install`, `--allow-remove`, `--allow-update`, and `--allow-save-input`. An install or update runs your package manager, install scripts included. It does not get `--allow-exec`.

The [Kubb Studio privacy policy](https://kubb.studio/privacy) lists what a connected client can read and how long Studio keeps it.

## Revoke access {#revoke}

1. In Studio, open **Settings**, **Organization**, **Integrations**, **Kubb Studio MCP**.
2. On the **Sessions** tab, find the client and select **Revoke**.

The client's next call fails, its unused pairing codes stop working, and the agents it paired are disconnected. You can revoke the clients you connected. Owners and admins can revoke any member's.

To remove the connector from Claude as well, delete it under **Settings**, **Connectors**.

## Limits

- 100 requests a minute per connected client.
- A run's result, file hashes, and code index stay available for one hour. After that, start a new run.
- `kubb_studio_list_runs` lists runs for 90 days.
- A config with several entries runs its first, unless the call names one with `config`.

## FAQ

::accordion

:::accordion-item{label="Does Kubb Studio see my OpenAPI spec or my code?"}

Studio does not store your spec or the content of your generated files. Your agent sends file content only when its permissions allow it, such as for a diff. A diagnostic can quote the part of the spec it is about.

:::

:::accordion-item{label="Claude says I have no agents. What now?"}

`kubb_studio_list_agents` answers an empty list until an agent is paired. Run `kubb studio` in your project and approve the pairing code, or ask Claude to pair an agent, which calls `kubb_studio_connect`.

:::

:::accordion-item{label="Can a run change files I did not pick?"}

A run writes only to the output folders of the `kubb.config.ts` in the agent's checkout, and only when the agent runs with `--allow-write`. One exception: an agent with `--allow-exec` also runs the commands in your `output.postGenerate`, and such a command can change other files. Use a dry run to see the generated changes first.

The config and extension tools change more. `kubb_studio_config` edits `kubb.config.ts`. `kubb_studio_add`, `kubb_studio_update`, and `kubb_studio_remove` also change `package.json` and the lockfile, and run your package manager, whose install scripts can change any file. An agent you pair with `kubb studio` allows them only when you grant those permissions.

:::

:::accordion-item{label="How is this different from running the kubb CLI?"}

An agent with a shell, such as Claude Code, Cursor, or Codex, can run `kubb generate` in your project. It needs no account, and the CLI prints [agent output](/docs/5.x/reference/commands/generate#agent-output). The Kubb Studio connector is a remote server that reaches the agents paired with your Studio organization, so it also works from clients without a shell, such as Claude on the web or Claude Desktop.

:::

::

## See also

::card-group

:::card{title="Connect a project to Kubb Studio" to="/docs/5.x/integrations/studio"}
Pair an agent and choose what it shares.
:::

:::card{title="kubb studio" to="/docs/5.x/reference/commands/studio#pair-with-a-code"}
How an agent pairs with a one-time code.
:::

:::card{title="Agent output" to="/docs/5.x/reference/commands/generate#agent-output"}
What `kubb generate` prints for an AI agent.
:::

::
