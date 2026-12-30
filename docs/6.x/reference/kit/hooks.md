---
layout: doc
title: Hooks and events - Follow a build from code
description: Read the JSON events of a Kubb build from code, and use the three kubb:* hooks to act before the build goes on.
outline:
  - 2
  - 3
order: 11
navigation:
  title: Hooks and events
  icon: i-iconoir-refresh-double
---

# Hooks and events

Kubb tells the code that runs a build what happens in two ways:

| Use                 | To                                                  | Kubb waits for you |
| ------------------- | --------------------------------------------------- | ------------------ |
| An [event](#events) | Follow the build: show progress, log, or send it on | No                 |
| A [hook](#hooks)    | Do something before the build goes on               | Yes                |

A plugin uses neither. It writes files from [templates](/docs/6.x/reference/kit/templates), and adds files after every plugin ran with [`finalize`](/docs/6.x/reference/kit/plugins#finalize).

## Events

An event is a plain JSON object with a `type` and `data`. [`Kubb.generate(configs)`](/docs/6.x/reference/kit/engine#kubb-generate) sends them on `events` while it builds:

```typescript [build.ts]
import { Kubb } from '@kubb/core'
import config from './kubb.config.ts'

const run = Kubb.generate([config])

async function report() {
  for await (const { type, data } of run.events) {
    if (type === 'kubb:action:end' && data.kind === 'plugin') console.log(`${data.name} finished in ${data.duration}ms`)
  }
}

const reporting = report().catch(console.error)
for await (const { success } of run) if (!success) process.exitCode = 1
await reporting
```

The build runs while you loop over `run`, so read `run.events` beside that loop and not in place of it.

Each event is plain JSON, so `JSON.stringify(event)` is all another process needs to read it.

### Event types

| Event                | `data`                                                                            | Sent                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `kubb:start`         | `{ command, name, plugins, kubbVersion, capabilities, protocol }`                 | Once per config, before setup.                                                                                      |
| `kubb:step:start`    | `{ step, label, total }`                                                          | When a step begins: `files`, `format`, `lint`, or `commands`, the `postGenerate` commands.                          |
| `kubb:step:progress` | `{ step, completed, total, items, nodes }`                                        | While `plugins` walks the spec, with the visited `nodes`, and as `files` are written, with their paths in `items`.  |
| `kubb:step:end`      | `{ step, title, input, adapter, nodeCounts, files, outputDir, total, unchanged }` | When a step ends. `parse` and `plugins` send no `kubb:step:start`.                                                  |
| `kubb:action:start`  | `{ id, kind, step, name, command, args }`                                         | Before a plugin or a command. `kind` is `plugin` or `command`.                                                      |
| `kubb:action:output` | `{ id, line }`                                                                    | For each output line of a command.                                                                                  |
| `kubb:action:end`    | `{ id, kind, step, name, command, args, success, duration, exitCode, error }`     | After a plugin or a command. `duration` is a plugin's own time in milliseconds.                                     |
| `kubb:message`       | `{ level, message, info, details }`                                               | For a text of level `info`, `success`, `warn`, or `error`.                                                          |
| `kubb:diagnostic`    | `{ code, message, severity, location, position, help, plugin, docsUrl }`          | For each coded [diagnostic](/docs/6.x/reference/diagnostics). `position` is the file, line, and column in the spec. |
| `kubb:result`        | `{ status, duration, fileCount, failedPlugins, errors, warnings }`                | Last for each config. `duration` is in milliseconds.                                                                |

A config that Kubb refuses with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config) sends only its `kubb:diagnostic`, without a `kubb:start` or `kubb:result`.

A field without a value is left out. Skip an event, a step, or a field you do not know, since a later version can add one.

### Event envelope {#envelope}

| Field       | Holds                                                                           |
| ----------- | ------------------------------------------------------------------------------- |
| `type`      | The name of the event.                                                          |
| `data`      | The payload from the table above.                                               |
| `run`       | `{ id }`, the same for every config of one `Kubb.generate` call.                |
| `seq`       | The place of the event in the run, from `0`. A gap means Kubb dropped an event. |
| `timestamp` | When it was sent, in milliseconds since 1970.                                   |

Paths are relative to the project root, except `outputDir` and an `input` outside the root, which is sent as the config writes it. The URL in `input` has no query. The `args` and the output of a command can hold one, so keep tokens out of them. An error stack is left out, since it holds local paths.

### `createRun` {#create-run}

Make the run yourself to set its id or to send your own events between those of the build. `cancel()` stops the build at its next checkpoint, and `close()` ends `events`:

```typescript [build.ts]
import { createRun, Kubb } from '@kubb/core'
import config from './kubb.config.ts'

const run = createRun({ id: 'run-1' })
run.emit({ type: 'kubb:message', data: { level: 'info', message: 'Reading the spec' } })

for await (const { success } of Kubb.generate([config], { run })) console.log(success)
run.close()
```

### A slow reader {#slow-reader}

A reader never slows down or fails a build. Kubb keeps up to 1,024 events for it. When that is nearly full, Kubb drops progress and messages of level `info` and `success`. When other events fill it too, the `for await` loop over `events` throws, and the build goes on.

### Schema and fixtures {#schema}

`@kubb/core` ships what you need to read events in another language or to test a reader:

- `@kubb/core/schemas/kubb-event.json` is the JSON Schema of one event.
- `@kubb/core/fixtures/run.ndjson`, `failed-run.ndjson`, and `failed-command.ndjson` are recorded runs, one event per line. `v5-run.ndjson` comes from a Kubb 5 runner, which sends no `seq` and no `protocol`.

## Hooks

Add a listener before the build with `hook(name, handler)`. Kubb waits for it, and it returns a function that removes the listener:

```typescript [build.ts]
import { createKubb } from 'kubb'
import config from './kubb.config.ts'

const kubb = createKubb(config)
const remove = kubb.hooks.hook('kubb:plugins:start', ({ meta }) => {
  console.log(`Generating from ${meta?.title}`)
})

await kubb.generate()
remove()
```

| Hook                  | Payload                                        | Called                                                                                     |
| --------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `kubb:plugins:start`  | `{ config, adapter, meta, nodeCounts, files }` | When the AST is ready, before the plugins run. Skipped when no adapter parsed input.       |
| `kubb:plugins:end`    | `{ config, files }`                            | After every plugin, before Kubb empties the output folder and writes.                      |
| `kubb:file:processed` | `{ file, source, stored }`                     | After each file is printed, written or not. See [File hook payloads](#file-hook-payloads). |

A listener reads the build and does not add to it. A listener that throws fails the build.

## Order {#order}

::lifecycle-timeline
::

One config sends its events and calls its hooks in this order:

```text
kubb:start
kubb:step:end        parse
  hook kubb:plugins:start
kubb:action:start    one per plugin
kubb:step:progress   plugins
kubb:action:end      one per plugin, after every finalize
  hook kubb:plugins:end
kubb:step:start      files
  hook kubb:file:processed, one per file
kubb:step:progress   files
kubb:step:end        files
kubb:step:end        plugins
kubb:diagnostic      one per problem of the build
kubb:step:start      format, then lint, then commands
kubb:step:end        each after its own commands
kubb:result
```

The last steps run only after an error-free build that wrote its files, and only for a pass set in `output.format`, `output.lint`, or `output.postGenerate`.

## Less common cases {#less-common-cases}

### The walk {#the-walk}

Kubb walks the input once, schemas before operations. A plugin's [templates](/docs/6.x/reference/kit/templates) run inside that walk, and no hook stands for a node on its own.

- Each node reaches every plugin, in plugin order, before the walk moves on.
- A template that throws stops its plugin with `KUBB_PLUGIN_FAILED`, naming the node. Other plugins finish.
- To act on each node, write a template.
- A walk sends at most 100 `kubb:step:progress` events, however large the spec is.

### File hook payloads {#file-hook-payloads}

| `kubb:file:processed` field | Holds                                                                           |
| --------------------------- | ------------------------------------------------------------------------------- |
| `file`                      | The `FileNode`.                                                                 |
| `source`                    | The printed text, before Kubb trims it for the file and before any output pass. |
| `stored`                    | The file's previous content on disk, or `null` when Kubb read none.             |

`kubb:file:processed` fires for every printed file, including a file Kubb does not write: an unchanged file, or any file when [`output.write`](/docs/6.x/reference/configuration#outputwrite) is `false`. `stored` is `null` when the file is missing, when `output.clean` emptied its folder, and for every file when `output.write` is `false`, since Kubb then reads no file.
