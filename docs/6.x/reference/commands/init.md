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

| Flag                    | Default | What it does                                                                        |
| ----------------------- | ------- | ----------------------------------------------------------------------------------- |
| `--yes`, `-y`           | `false` | Uses the defaults, without prompts or a review                                      |
| `--input`, `-i <path>`  |         | Spec path or URL                                                                    |
| `--output`, `-o <path>` |         | Output folder                                                                       |
| `--plugins <ids>`       |         | Comma-separated plugins, such as `ts,zod`                                           |
| `--dry-run`             | `false` | Runs the wizard without installing, writing, or generating                          |
| `--json`                | `false` | Prints [the result as JSON](/docs/6.x/reference/commands#setup-json). Needs `--yes` |

- `--plugins` takes [registry ids](/docs/6.x/reference/commands#ids) or short names. An unknown or unsupported id stops `kubb init`.
- `--input`, `--output`, and `--plugins` each skip their question. All three together also skip the review.

> [!CAUTION]
> `--yes` overwrites an existing `kubb.config.ts`. Without it, Kubb asks first.

## Examples

```shell [Terminal]
npx kubb init --yes   # the defaults, no prompts
npx kubb init --yes --input ./openapi.yaml --plugins ts,zod --output src/api
```

## What the wizard does

::steps{level="3"}

### Detect the project

- Finds the package manager as in [Project files](/docs/6.x/reference/commands#project-files).
- Offers to create a missing `package.json`.
- Looks for `openapi*` or `swagger*` files (`.yaml`, `.yml`, or `.json`) up to three folders deep.
- Skips `node_modules`, `dist`, `build`, `coverage`, and hidden folders.

For a spec with another name or a deeper path, pass [`--input`](#options).

### Ask three questions

| Question                                         | Choices                                                     | Default                                     |
| ------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------- |
| Which spec to read                               | A file it found, a URL, or another file                     | The first file found, else `./openapi.yaml` |
| Which [plugins](/extensions/kind/plugins) to add | Registry plugins that support the Kubb and Node.js versions | `plugin-ts`                                 |
| Output folder                                    | Any path                                                    | `./src/gen`                                 |

The wizard names a missing plugin and asks again when a plugin you picked needs another, such as a client plugin for `plugin-react-query`.

### Review the config

The review shows `kubb.config.ts`, the packages to install, and the missing runtime libraries. **Change a choice** asks the questions again.

### Install, write, and generate

1. Installs `kubb` at the CLI version, and each plugin at its registry pin.
2. Installs missing [runtime libraries](/docs/6.x/reference/commands/add#add-runtime-dependencies) as regular dependencies.
3. Writes `kubb.config.ts`.
4. Adds a `"generate": "kubb generate"` script when `package.json` has none.
5. Generates.

::

## Exit codes

| Code | When                                                  |
| ---- | ----------------------------------------------------- |
| `0`  | Kubb is set up, or a prompt was canceled              |
| `1`  | The setup or the first generation fails               |
| `2`  | A flag is unknown or has an invalid value             |
| `3`  | Kubb is set up, but a runtime library did not install |

Code `1` means one of these:

- The first generation fails. The setup stays.
- A plugin misses a dependency, with `--yes` or all three value flags.
- A plugin is unknown or unsupported.
- The registry cannot be read, or the install fails.
