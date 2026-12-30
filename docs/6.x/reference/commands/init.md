---
layout: doc
title: kubb init - Set up Kubb in a project
description: The init command detects the spec and package manager, asks for plugins and an output folder, then installs Kubb and writes kubb.config.ts.
outline:
  - 2
  - 3
order: 1
navigation:
  title: kubb init
  icon: i-iconoir-magic-wand
---

# kubb init

`kubb init` asks three questions, shows the config, then installs Kubb, writes `kubb.config.ts`, and generates.

```shell [Usage]
npx kubb init [options]
```

## Options

| Flag                    | Default | What it does                                                                                                                                                                  |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--yes`, `-y`           | `false` | Skip every prompt and the review, and use the defaults. Overwrites an existing `kubb.config.ts`.                                                                              |
| `--input`, `-i <path>`  |         | Spec path or URL. Skips the spec question.                                                                                                                                    |
| `--output`, `-o <path>` |         | Output folder. Skips the output question.                                                                                                                                     |
| `--plugins <ids>`       |         | Comma-separated [registry ids](/docs/6.x/reference/commands#ids) or short names, such as `ts,zod`. Skips the plugin question. An unknown or unsupported id stops `kubb init`. |
| `--dry-run`             | `false` | Run the wizard without installing, writing, or generating.                                                                                                                    |

All three value flags also skip the review. Without `--yes`, Kubb asks before it overwrites `kubb.config.ts`.

## Examples

```shell [Terminal]
npx kubb init --yes   # the defaults, no prompts
npx kubb init --yes --input ./openapi.yaml --plugins ts,zod --output src/api
```

## What the wizard does

::steps{level="3"}

### Detect the project

Kubb finds the package manager as in [Project files](/docs/6.x/reference/commands#project-files) and offers to create a missing `package.json`. It looks for `openapi*` or `swagger*` files (`.yaml`, `.yml`, or `.json`) up to three folders deep, skipping `node_modules`, `dist`, `build`, `coverage`, and hidden folders. For a spec with another name or a deeper path, pass [`--input`](#options).

### Ask three questions

| Question                                         | Choices                                                     | Default                                     |
| ------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------- |
| Which spec to read                               | A file it found, a URL, or another file                     | The first file found, else `./openapi.yaml` |
| Which [plugins](/extensions/kind/plugins) to add | Registry plugins that support the Kubb and Node.js versions | `plugin-ts`                                 |
| Output folder                                    | Any path                                                    | `./src/gen`                                 |

Before the questions, Kubb prints the first spec it found with its version and operation count, and how many more it found.

### Review the config

When a picked plugin needs another, such as a client plugin for `plugin-react-query`, or a [`requires`](/docs/6.x/reference/kit/manifest#requires) capability no picked plugin provides with default options, the wizard names it and asks again. It then shows `kubb.config.ts`, the packages to install, and the missing runtime libraries. **Change a choice** answers the prompts again.

### Install, write, and generate

Kubb installs `kubb` at the CLI version, each plugin at its registry pin, and missing [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) as regular dependencies. It writes `kubb.config.ts`, adds a `"generate": "kubb generate"` script when `package.json` has none, and generates.

::

## Exit codes

| Code | When                                                                                                                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Kubb is set up, or a prompt was canceled.                                                                                                                                                                        |
| `1`  | The first generation fails, and the setup stays. Or a plugin misses a dependency (with `--yes` or all three value flags), a plugin is unknown or unsupported, the registry cannot be read, or the install fails. |
| `2`  | A flag is unknown or has an invalid value.                                                                                                                                                                       |
| `3`  | Kubb is set up, but a runtime library did not install.                                                                                                                                                           |
