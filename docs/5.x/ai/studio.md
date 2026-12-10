---
layout: doc
title: Connect Claude to Kubb Studio
description: Add the Kubb Studio MCP connector to Claude, Claude Code, or another MCP client to run Kubb on your runners, look up generated code, and revoke access.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Kubb Studio connector
  icon: i-iconoir-cube
---

# Connect Claude to Kubb Studio

The Kubb Studio connector is a remote [Model Context Protocol](https://modelcontextprotocol.io/) server at `https://mcp.kubb.studio/mcp`. Claude uses it to run Kubb on a runner paired with [Kubb Studio](https://kubb.studio), list the changed files, and find where Kubb generated a schema or operation.

Kubb still runs on your machine. The runner generates from the `kubb.config.ts` in its own checkout.

> [!NOTE]
> The connector needs a Kubb Studio organization on the Pro plan. Without one, let your editor's agent run the `kubb` CLI, which prints [plain output](/docs/5.x/reference/commands/generate#plain-output).

## Before you connect

You need:

- A [Kubb Studio](https://kubb.studio) organization on the Pro plan. On a lower plan, every tool answers an error that links to the billing page.
- A project with a `kubb.config.ts` and Kubb 5.31.0 or later. Studio refuses runners on older versions.
- One runner paired with Studio. Run [`kubb studio start`](/docs/5.x/integrations/studio) in the project, or let the client pair its own runner with [`kubb_pair_runner`](#tools).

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

On its first call, the client opens Kubb Studio in your browser. Sign in, pick the organization, review the [permissions](#permissions), and select **Approve**.

Studio shows the same steps with copy buttons under **Settings**, **Organization**, **Integrations**, **Kubb Studio MCP**.

## Tools {#tools}

| Tool                       | What it does                                                                                                                                                                                                                                        | Changes data |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `kubb_find_generated_code` | Finds where Kubb generated a schema or operation, and which operations use a schema. Also lists a route or tag.                                                                                                                                     | No           |
| `kubb_search_options`      | Finds a plugin, adapter, or parser option with its default, choices, and current value.                                                                                                                                                             | No           |
| `kubb_search_extensions`   | Searches the registry for plugins, adapters, and parsers by words, like [`kubb search`](/docs/5.x/reference/commands/search). Needs a `query`.                                                                                                      | No           |
| `kubb_list_extensions`     | Lists a runner's installed extensions and the update the registry offers for each, like [`kubb list`](/docs/5.x/reference/commands/list).                                                                                                           | No           |
| `kubb_list_runners`        | Lists the runners the client may use, and whether each is online. Also lists the organization's projects, with their runners and newest run.                                                                                                        | No           |
| `kubb_list_runs`           | Lists past runs, with who started each and through which client.                                                                                                                                                                                    | No           |
| `kubb_list_builds`         | Lists the organization's unexpired [build packages](/docs/5.x/integrations/ci) with their install line. Filters by project, runner, or pull request.                                                                                                | No           |
| `kubb_get_run`             | Waits for a run and returns its status, changed files, diagnostics, and build.                                                                                                                                                                      | No           |
| `kubb_pair_runner`         | Returns a one-time pairing code, valid 5 minutes, and a `kubb studio start` command. Run the command in the client's sandbox or on your machine: it pairs the runner, then connects in the background.                                              | Yes          |
| `kubb_start_runner`        | Returns the `kubb studio start` command that starts the runner the client paired, with a pairing code when it has none yet. Start other runners from Studio or on their own machine.                                                              | Yes          |
| `kubb_stop_runner`         | Stops an online runner the client paired. It exits and keeps its pairing, so `kubb_start_runner` starts it again. Needs Kubb 5.34.0 or later on the runner.                                                                                                           | Yes          |
| `kubb_generate`            | Starts a run on a runner. `dryRun` previews the changes and writes nothing.                                                                                                                                                                         | Yes          |
| `kubb_build`               | Builds a runner's project and publishes it as a new [build package](/docs/5.x/integrations/ci), like **Build** in the Studio editor. Takes `bump` or `version`, or neither for the next version.                                                    | Yes          |
| `kubb_edit_config`         | Changes an option in `kubb.config.ts` with `set`, and regenerates. `input` points the config at another public spec URL.                                                                                                                            | Yes          |
| `kubb_add_extensions`      | Installs the registry extensions in `ids`, such as `plugin-zod` or a community `owner/slug`, adds them to `kubb.config.ts`, and regenerates. Adds the HTTP client you pick, or `plugin-fetch`, when a plugin such as `plugin-react-query` has none. | Yes          |
| `kubb_update_extensions`   | Updates the extensions in `ids`, or the ones you pick, to the registry's pinned version, and regenerates.                                                                                                                                           | Yes          |
| `kubb_remove_extensions`   | Removes the extensions in `ids` from `kubb.config.ts`, uninstalls them, and regenerates. Extensions that ship with `kubb` stay.                                                                                                                     | Yes          |

`kubb_get_run_log` feeds the run card in Claude and Claude Desktop. The model does not call it.

`kubb_generate` overwrites the generated files in the runner's checkout. When a call names no runner, Claude asks you to pick one and approve the run. The tool waits up to 50 seconds, so the answer usually holds the changed files.

`kubb_build` publishes a new version of the runner's project and never overwrites one. When a call names no runner, Claude asks you to pick a managed, Docker, or CLI runner and approve the build. It follows the rules of **Build** in the editor: only owners and admins can build. Once the package is published, the answer holds its `npm i` line. A longer build answers with its run, which `kubb_get_run` follows.

`kubb_edit_config`, `kubb_add_extensions`, `kubb_update_extensions`, and `kubb_remove_extensions` work only on a runner the client paired itself with `kubb_pair_runner`. For a runner you paired with `kubb studio start`, use the Studio editor or edit `kubb.config.ts`.

### Pick what a call leaves open {#pick}

A tool asks you to choose when the call leaves a choice open:

- `kubb_add_extensions` or `kubb_remove_extensions` without `ids`: you pick as many as you like. `kubb_add_extensions` offers the official and community extensions you have not installed. `kubb_remove_extensions` offers the installed ones except adapters. Neither lists the extensions that ship with `kubb`.
- `kubb_update_extensions` without `ids`: you pick from the extensions that have a newer version. A major version starts unselected, as in `kubb update`, since it can break the generated code. A client without the picker applies every update except majors, without asking which.
- `kubb_add_extensions` with a plugin that needs an HTTP client, such as `plugin-react-query`: you pick the client, `plugin-fetch` by default.
- `kubb_edit_config` with an option but no value: you pick one of the option's choices.
- A `kubb.config.ts` with several entries, when the call names none: `kubb_edit_config` and the extension tools ask which entry to use.
- Several runners the client paired online: `kubb_search_options`, `kubb_edit_config`, `kubb_list_extensions`, and the extension tools ask which runner to use.

A client that supports MCP form elicitation shows a picker with a section for the official extensions and one for the community ones, each sorted by id. It shows each extension as `kubb add`, `kubb remove`, and `kubb update` do, such as `plugin-zod · Zod schemas from your spec` or `plugin-zod · 1.0.0 → 2.0.0 · major`. Other clients get the choices as text, and Claude asks you in the chat.

An extension tool changes up to three extensions per call, so Claude calls it again for the rest.

### Try it

```text [Claude]
Which of my Kubb runners are online?
Regenerate my API client with Kubb.
What would change in the generated code if I ran Kubb now?
Where did Kubb generate the Pet schema, and which operations use it?
Add Zod schemas and React Query hooks to my generated client.
Add a Kubb plugin to my project.
Make int64 fields a number instead of a bigint.
```

Claude and Claude Desktop show each result in a card: a run with its log and diff, a lookup with links to the Studio editor, or a list of runners, runs, or builds.

## Permissions {#permissions}

The approval page lists the permissions the client asks for. Before you approve, you can turn off any of them except `runner:generate`.

| Permission        | Lets the client                                                                                                                   | Default      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `runner:generate` | Run generations on your runners.                                                                                                  | On, required |
| `runner:pair`     | Pair its own Kubb runners, then change their `kubb.config.ts` and add or remove plugins on them. They run only for that client.   | On           |
| `runner:read`     | List your runners, projects, and runs, see which runners are connected, and read run results and the index of the generated code. | On           |
| `build:read`      | List the organization's build packages.                                                                                           | On           |
| `build:create`    | Start builds with `kubb_build`. Only owners and admins get it.                                                                    | On           |
| `offline_access`  | Stay connected until you disconnect it.                                                                                           | On           |

A tool whose permission is off returns an error that names the permission. To grant it later, connect the client again.

The client works in one organization and runs only your own runners and the runners it paired itself. `kubb_build` is the exception: an owner or admin can build on any managed, Docker, or CLI runner of the organization.

### What your runner shares

A runner's own [permissions](/docs/5.x/integrations/studio#permissions) decide what leaves your machine, whatever the client was granted:

- Without `--allow-read`, Studio gets file paths and hashes and no file content. A run has no diff, and a dry run is refused.
- With `--allow-read-input`, Studio reads the input spec as Kubb parsed it, even without `--allow-read`. Without it, the runner sends no code index, and `kubb_find_generated_code` answers how to turn it on.
- Without `--allow-write`, a run leaves your output folder unchanged.
- With `--allow-exec` and `--allow-write`, a run without errors also runs the formatter, the linter, and the commands in [`output.postGenerate`](/docs/5.x/reference/configuration#outputpostgenerate).

A runner the client pairs with `kubb_pair_runner` starts with `--allow-write`, `--allow-read`, `--allow-read-input`, `--allow-config-edit`, `--allow-add`, `--allow-remove`, `--allow-update`, and `--allow-input-edit`, but not `--allow-exec`. An add or update runs your package manager, install scripts included.

> [!WARNING]
> A community extension comes from its author, not from Kubb. Its install scripts and its code run on your runner with the same access as Kubb. Add one only from an author you trust.

The [Kubb Studio privacy policy](https://kubb.studio/privacy) lists what a connected client can read and how long Studio keeps it.

## Revoke access {#revoke}

1. In Studio, open **Settings**, **Organization**, **Integrations**, **Kubb Studio MCP**.
2. On the **Sessions** tab, find the client and select **Revoke**.

The client's next call fails, its unused pairing codes stop working, and the runners it paired are disconnected. You can revoke the clients you connected. Owners and admins can revoke any member's.

To remove the connector from Claude as well, delete it under **Settings**, **Connectors**.

## Limits

- 100 requests a minute per connected client.
- A run's result, file hashes, and code index stay available for one hour. After that, start a new run.
- `kubb_list_runs` lists runs for 90 days.
- `kubb_generate` runs the first entry of a config with several, unless the call names one with `entry`. The other tools ask which entry to use, see [Pick what a call leaves open](#pick).

## FAQ

::accordion

:::accordion-item{label="Does Kubb Studio see my OpenAPI spec or my code?"}

Studio does not store your spec or the content of your generated files. Your runner sends file content only when its permissions allow it, such as for a diff. A diagnostic can quote the part of the spec it is about.

:::

:::accordion-item{label="Claude says I have no runners. What now?"}

`kubb_list_runners` returns an empty list until you pair a runner. Run `kubb studio start` in your project and approve the pairing code, or ask Claude to pair one with `kubb_pair_runner`.

:::

:::accordion-item{label="Can a run change files I did not pick?"}

A run writes only to the output folders of the runner's `kubb.config.ts`, and only with `--allow-write`. The exception is `--allow-exec`: the runner then also runs your `output.postGenerate` commands, which can change other files. A dry run shows the generated changes first.

`kubb_edit_config` edits `kubb.config.ts`. The extension tools also change `package.json` and the lockfile and run your package manager, whose install scripts can change any file. These tools work only on a runner the client paired with `kubb_pair_runner`.

:::

:::accordion-item{label="How is this different from running the kubb CLI?"}

An agent with a shell, such as Claude Code, Cursor, or Codex, can run `kubb generate` in your project with no account, and the CLI prints [plain output](/docs/5.x/reference/commands/generate#plain-output). The connector is a remote server that reaches the runners paired with your Studio organization, so it also works from clients without a shell, such as Claude on the web or Claude Desktop.

:::

::

## See also

::card-group

:::card{title="Connect a project to Kubb Studio" to="/docs/5.x/integrations/studio"}
Pair a runner and choose what it shares.
:::

:::card{title="kubb studio" to="/docs/5.x/reference/commands/studio#pair-with-a-code"}
How a runner pairs with a one-time code.
:::

:::card{title="Plain output" to="/docs/5.x/reference/commands/generate#plain-output"}
What `kubb generate` prints for an AI agent or CI.
:::

::
