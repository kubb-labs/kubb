---
layout: doc
title: Lifecycle hooks - Every kubb:* build event
description: Every kubb:* hook a build fires, its payload, and when it fires.
  Listen with kubb.hooks.hook(name, handler) or from a plugin's hooks map.
outline:
  - 2
  - 3
order: 11
navigation:
  title: Lifecycle hooks
  icon: i-iconoir-refresh-double
---

# Lifecycle hooks

Each build phase fires a `kubb:*` hook on one emitter, typed by `KubbHooks`, and Kubb awaits each handler. [Architecture](/docs/6.x/introduction/architecture#lifecycle) explains the lifecycle.

## Listening

Add a listener before `build()` with `kubb.hooks.hook(name, handler)` on a [`createKubb`](/docs/6.x/reference/kit/engine#createkubb) instance. It returns a remover.

```ts
kubb.hooks.hook('kubb:plugin:end', ({ plugin, duration }) => {
  console.log(`${plugin.name} finished in ${duration}ms`)
})
```

## Firing order

::lifecycle-timeline
::

## Generation run

Only `.generate()` fires these, not `.build()` or `.safeBuild()`, and only the CLI fires `lifecycle`.

| Hook                                 | Payload                                                            | Fires                                                                   |
| ------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `kubb:lifecycle:start`               | `{ version }`                                                      | CLI only, before the first config.                                      |
| `kubb:generation:start`              | `{ config }`                                                       | Before setup.                                                           |
| `kubb:setup:start`, `kubb:setup:end` | none                                                               | Around the driver setup. `end` also fires when setup fails.             |
| `kubb:generation:end`                | `{ config, files, status, diagnostics, filesCreated, hrStart }`    | After the output passes.                                                |
| `kubb:generation:summary`            | `{ duration, fileCount, failedPlugins, status, errors, warnings }` | Right after `kubb:generation:end`. `duration` is in milliseconds.       |
| `kubb:lifecycle:end`                 | none                                                               | CLI only, after the last config.                                        |

## Build pipeline

`.generate()`, `.build()`, and `.safeBuild()` all fire these hooks.

| Hook                                                       | Payload                                                                   | Fires                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `kubb:build:start`                                         | `{ config, adapter, meta, nodeCounts, getPlugin, files, upsertFile }`     | When the AST is ready, before plugins run. Skipped when no adapter parsed input.                 |
| `kubb:plugin:start`                                        | `{ plugin }`                                                              | Before a plugin's templates run.                                                                 |
| `kubb:generate:schema`, `kubb:generate:operation`          | `(node, ctx)`                                                             | For each node the plugin keeps, after its templates of that kind.                                |
| `kubb:generate:operations`                                 | `(nodes, ctx)`                                                            | Once, with every kept operation, after the `Operations` templates.                               |
| `kubb:plugin:end`                                          | `{ plugin, duration, success, error, config, files, upsertFile }`         | After a plugin finishes.                                                                         |
| `kubb:plugins:end`                                         | `{ config, files, upsertFile }`                                           | After every plugin, before writing. Add aggregate files, such as barrels, here.                  |
| `kubb:files:processing:start`, `kubb:files:processing:end` | `{ files }`, `{ files, unchanged }`                                       | Around writing. `unchanged` lists unchanged paths.                                               |
| `kubb:files:processing:update`                             | `{ files }`                                                               | As files are written, with progress records (`{ processed, total, percentage, file, config }`).  |
| `kubb:file:processed`                                      | `{ file, source, stored }`                                                | After each file is printed, written or not. See [File hook payloads](#file-hook-payloads).       |
| `kubb:build:end`                                           | `{ files, config, outputDir }`                                            | After every file is written and the adapter has settled.                                         |

`kubb:generate:*` fire only for a `kubb/kit` plugin with templates of that kind, when an adapter parsed input.

The `duration` of `kubb:plugin:end` is the time the plugin spent in its `kubb:plugin:start` hook and in [the walk](#the-walk), in milliseconds. Time in other plugins is not included.

## Output passes

After an error-free build that wrote its files, `.generate()` fires these for each pass set in `output.format`, `output.lint`, or `output.postGenerate`. A config with [`output.write: false`](/docs/6.x/reference/configuration#outputwrite) skips them.

| Hook                                       | Payload                                       | Fires                                                                                    |
| ------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `kubb:format:start`, `kubb:format:end`     | none                                          | Around the formatter.                                                                    |
| `kubb:lint:start`, `kubb:lint:end`         | none                                          | Around the linter.                                                                       |
| `kubb:commands:start`, `kubb:commands:end` | none                                          | Around the `postGenerate` commands. `end` also fires when the run aborts between them.   |
| `kubb:command:start`                       | `{ id, command, name, args }`                 | Before one command.                                                                      |
| `kubb:command:line`                        | `{ id, line }`                                | For each output line of a command.                                                       |
| `kubb:command:end`                         | `{ id, command, name, args, success, error }` | After one command. A failed command also carries `stdout`, `stderr`, and its `exitCode`. |

## Messaging

These fire at any point.

| Hook                                     | Payload             | Fires for                                                                  |
| ---------------------------------------- | ------------------- | -------------------------------------------------------------------------- |
| `kubb:info`, `kubb:success`, `kubb:warn` | `{ message, info }` | A message, a completed step, or a problem that does not fail the build.    |
| `kubb:error`                             | `{ error, meta }`   | An error without a diagnostic code, so its stack survives.                 |
| `kubb:diagnostic`                        | `{ diagnostic }`    | A coded [diagnostic](/docs/6.x/reference/diagnostics) or an update notice. |

## Less common cases {#less-common-cases}

### Hook listener scope {#hook-listener-scope}

A plugin's `hooks` map gets the hooks from `kubb:setup:end` to `kubb:build:end`:

- Kubb adds the listeners during setup and removes them when the build ends. They never get the `lifecycle` and `generation` hooks or the output passes.
- Each listener gets the hook's payload, and then [`ctx`](/docs/6.x/reference/kit/context#hooks) as its last argument. A listener added with `kubb.hooks.hook()` gets only the payload.
- When one throws, Kubb reports [`KUBB_PLUGIN_FAILED`](/docs/6.x/reference/diagnostics#kubb-plugin-failed) for its plugin, and the others still run and write files.
- `.generate()` and the bundler plugins skip `kubb:lifecycle:start`.

### The walk {#the-walk}

Kubb walks the input once, schemas before operations. A plugin's [templates](/docs/6.x/reference/kit/templates) run inside that walk, and no hook stands for a node on its own.

- Each node reaches every plugin, in plugin order, before the walk moves on.
- A template that throws stops its plugin with `KUBB_PLUGIN_FAILED`, naming the node. Other plugins finish.
- To act on each node, write a template, or listen to `kubb:generate:*`.

### File hook payloads {#file-hook-payloads}

| `kubb:file:processed` field | Holds                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `file`                      | The `FileNode`.                                                                                 |
| `source`                    | The printed text, before Kubb trims it for the file and before any output pass.                 |
| `stored`                    | The file's previous content on disk, or `null` when Kubb read none.                             |

`kubb:file:processed` fires for every printed file, also for one Kubb did not write: a file that is unchanged, or any file when [`output.write`](/docs/6.x/reference/configuration#outputwrite) is `false`. `stored` is `null` when the file is missing, when `output.clean` emptied its folder, and for every file when `output.write` is `false`, since Kubb then reads no file.
