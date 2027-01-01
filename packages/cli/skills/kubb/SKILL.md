---
name: kubb
description: Use this skill when setting up Kubb, generating code from an OpenAPI specification with the kubb CLI, adding or updating Kubb plugins, or fixing a failed kubb run.
---

# Kubb CLI

Kubb generates TypeScript code, such as types, clients, hooks, and schemas, from an OpenAPI specification. This file matches the installed version of `@kubb/cli`.

## Rules

1. Run `kubb` through the project's package manager: `npx kubb`, `pnpm kubb`, `yarn kubb`, or `bunx kubb`.
2. Pass `--json` on every command. The result is one JSON document on stdout. Read its `status` and the exit code, not the text output.
3. Kubb never asks an agent a question, so pass the answers as flags: `--yes`, ids, `--input`.
4. Preview a change with `--dry-run` when the user did not ask for the change yet.
5. Never edit a generated file. Change `kubb.config.ts` or the spec, then generate again.
6. Add a plugin with `kubb add`, not by editing `package.json`. The registry pins the version that works with the installed Kubb.

## Commands

| Goal                           | Command                                                                         | Result key   |
| ------------------------------ | ------------------------------------------------------------------------------- | ------------ |
| Set up Kubb in a project       | `kubb init --yes --input ./openapi.yaml --output ./src/gen --plugins ts --json` | `setup`      |
| Check a spec                   | `kubb validate ./openapi.yaml --json`                                           | `validation` |
| Generate                       | `kubb generate --json`                                                          | `generation` |
| Generate without writing files | `kubb generate --dry-run --json`                                                | `generation` |
| Add a plugin                   | `kubb add plugin-zod --yes --json`                                              | `addition`   |
| See which updates exist        | `kubb update --dry-run --json`                                                  | `update`     |
| Install the non-major updates  | `kubb update --yes --json`                                                      | `update`     |
| Remove a plugin                | `kubb remove plugin-zod --yes --json`                                           | `removal`    |
| List the flags of a command    | `kubb <command> --help --json`                                                  | `help`       |

- `kubb init --yes` overwrites an existing `kubb.config.ts`. Check for one first, and use `kubb add` when it exists.
- `--plugins` and the ids of `add`, `update`, and `remove` are registry ids. `plugin-zod` is short for `kubb-labs/plugin-zod`, and `--plugins` also takes `zod`. Browse the ids at https://kubb.dev/extensions.
- `kubb update --yes` skips major versions. Name the id to take one: `kubb update plugin-zod --yes --json`.

## Read the result

`generation` and `validation` have a `status` of `success` or `failed`, and a `diagnostics` array:

```json
{
  "code": "KUBB_REF_NOT_FOUND",
  "severity": "error",
  "message": "Could not find a definition for #/components/schemas/Pet.",
  "location": { "kind": "schema", "pointer": "#/components/schemas/Pet" },
  "help": "Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.",
  "docsUrl": "https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found"
}
```

Fix each diagnostic with a `severity` of `error`: do what `help` says at `location`, and read `docsUrl` when that is not enough. Then run the command again.

`setup`, `addition`, `update`, and `removal` have a `status` of `success`, `planned`, `canceled`, `warning`, or `failed`, and one entry in `outcomes` for each extension, with its own `status`, `message`, and `details`. `planned` means a dry run that changed nothing. An outcome with `canceled` was left out, such as a major version `kubb update --yes` skips. Read `errors` when the status is `failed`.

## When a command cannot run

A command that cannot run prints one line of JSON on stderr, and nothing on stdout:

```json
{ "status": "action_required", "reason": "unknown_option", "message": "Unknown option: --nope", "next": [{ "command": "kubb generate --help" }] }
```

| `reason`                | What to do                                                     |
| ----------------------- | -------------------------------------------------------------- |
| `confirmation_required` | Add `--yes`, or `--dry-run` to preview                         |
| `json_not_supported`    | Run the command without `--json`                               |
| Any other               | Run the command in `next`, fix the arguments, and run it again |

## Exit codes

| Code | Meaning                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------- |
| `0`  | The command worked                                                                                                     |
| `1`  | The command failed. The result has the reason                                                                          |
| `2`  | A flag or an argument is wrong                                                                                         |
| `3`  | `init`, `add`, or `update` did its work, but a runtime library did not install. Install the library named in `details` |

## Docs

- Every page in one file: https://kubb.dev/llms-full.txt
- The options of `kubb.config.ts`: https://kubb.dev/docs/6.x/reference/configuration
- What each diagnostic code means: https://kubb.dev/docs/6.x/reference/diagnostics
