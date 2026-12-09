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

`kubb init` sets up Kubb in a project. It asks three questions, shows the config, then installs Kubb, writes `kubb.config.ts`, and runs the first generation.

```shell [Terminal]
npx kubb init
```

## What the wizard does

::steps{level="3"}

### Detect the project

Kubb finds the package manager by the rules in [Project files](/docs/5.x/reference/commands#project-files), and offers to create a `package.json` when there is none. It looks for `openapi*` or `swagger*` files (`.yaml`, `.yml`, or `.json`) up to three folders deep. See [Spec detection in kubb init](#init-spec-detection).

### Ask three questions

| Question                                         | Choices                                                         | Default                                     |
| ------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------- |
| Which spec to read                               | A file it found, a URL, or another file                         | The first file found, else `./openapi.yaml` |
| Which [plugins](/extensions/kind/plugins) to add | The registry plugins that support the Kubb and Node.js versions | `plugin-ts`                                 |
| Output folder                                    | Any path                                                        | `./src/gen`                                 |

Kubb does not pick plugins from the framework or installed libraries.

### Review the config

Kubb checks each plugin's [extension manifest](/docs/5.x/reference/kit/manifest). When a plugin needs one that was not picked, such as a client plugin next to `plugin-react-query`, or a capability in [`requires`](/docs/5.x/reference/kit/manifest#requires) that no picked plugin provides with its default options, the wizard names it and asks again.

It then shows `kubb.config.ts`, the packages to install, and the runtime libraries the plugins list and the project lacks. Pick **Change a choice** to answer the prompts again. Kubb asks before it overwrites an existing `kubb.config.ts`.

### Install, write, and generate

Kubb installs `kubb` at the CLI version and each plugin at its registry pin. It then installs the [runtime libraries](/docs/5.x/reference/commands/add#add-runtime-dependencies) the plugins list and the project lacks, such as `zod` for `plugin-zod`, as regular dependencies. It writes `kubb.config.ts`, adds a `"generate": "kubb generate"` script when `package.json` has none, and runs the first generation.

::

## Options

| Flag              | Alias | Default | What it does                                                                                                                                                                      |
| ----------------- | ----- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--yes`           | `-y`  | `false` | Skip every prompt and the review, and use the defaults. Overwrites an existing `kubb.config.ts`.                                                                                  |
| `--input <path>`  | `-i`  |         | Spec path or URL. Skips the spec question.                                                                                                                                        |
| `--output <path>` | `-o`  |         | Output folder. Skips the output question.                                                                                                                                         |
| `--plugins <ids>` |       |         | Comma-separated [registry ids](/docs/5.x/reference/commands#ids) or short names, such as `ts,zod`. Skips the plugin question. An id the registry does not list stops `kubb init`. |
| `--dry-run`       |       | `false` | Run the wizard without installing packages, writing files, or generating.                                                                                                         |

Each value flag skips only its own question, and all three together also skip the review. Without `--yes`, Kubb still asks before it overwrites `kubb.config.ts`.

## Examples

Run with the defaults and no prompts:

```shell [Terminal]
npx kubb init --yes
```

Set the spec, output folder, and plugins, with no prompts:

```shell [Terminal]
npx kubb init --yes --input ./openapi.yaml --plugins ts,zod --output src/api
```

```text [Output]
✓ Installed kubb @kubb/plugin-ts @kubb/plugin-zod with npm
✓ Installed zod with npm
✓ Wrote kubb.config.ts
✓ Generated 84 files in src/api
Kubb is set up. Run npm run generate after changing the spec.
```

## Exit codes

| Code | When                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Kubb is set up, or a prompt was canceled.                                                                                                                         |
| `1`  | The first generation or the runtime library install fails. The setup stays.                                                                                       |
| `1`  | A plugin misses a dependency (with `--yes` or all three value flags), a `--plugins` id is not in the registry, the registry cannot be read, or the install fails. |
| `2`  | A flag is unknown or has an invalid value.                                                                                                                        |

## Less common cases {#less-common-cases}

### Spec detection in kubb init {#init-spec-detection}

The spec search skips `node_modules`, `dist`, `build`, `coverage`, and hidden folders. It shows the version and operation count of the first spec found. For a spec with another name or a deeper path, pass [`--input`](#options).
