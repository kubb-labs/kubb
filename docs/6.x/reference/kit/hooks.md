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
    if (type === 'kubb:action:done' && data.kind === 'plugin') console.log(`${data.name} finished in ${data.duration}ms`)
  }
}

const reporting = report().catch(console.error)
for await (const { success } of run) if (!success) process.exitCode = 1
await reporting
```

The build runs while you loop over `run`, so read `run.events` beside that loop and not in place of it.

Each event is plain JSON, so `JSON.stringify(event)` is all another process needs to read it.

### Event types

| Event                | `data`                                                                           | Sent                                                                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kubb:run:start`     | `{ name }`                                                                       | Once per config, before setup.                                                                                                                                                                                                   |
| `kubb:step:start`    | `{ step, total }`                                                                | When a step begins: `plugins`, `files`, `format`, `lint`, or `commands`, the `postGenerate` commands. `total` counts the plugins to run or the files to write.                                                                   |
| `kubb:step:progress` | `{ step, completed, total, items, nodes }`                                       | While `plugins` walks the spec, with the visited `nodes`, and as `files` are written, with their paths in `items`.                                                                                                               |
| `kubb:step:done`     | `{ step, title, input, adapter, nodeCounts, total, unchanged }`                  | When a step ends. `parse` sends no `kubb:step:start`. For `files`, `total` counts every file of the build, and `unchanged` those that already held the same content.                                                             |
| `kubb:action:start`  | `{ id, kind, step, name, command, args }`                                        | Before a plugin or a command. `kind` is `plugin` or `command`.                                                                                                                                                                   |
| `kubb:action:output` | `{ id, line }`                                                                   | For each output line of a command.                                                                                                                                                                                               |
| `kubb:action:done`   | `{ id, kind, step, name, command, duration, status }`                            | After a plugin or a command. `duration` is its own time in milliseconds. A failed one adds `error` and the `exitCode` of a command.                                                                                              |
| `kubb:message`       | `{ level, message }`                                                             | For a note of level `info`, or a warning of level `warn`.                                                                                                                                                                        |
| `kubb:diagnostic`    | `{ code, message, severity, location, position, help, plugin, issues, docsUrl }` | For each problem, with its [code](/docs/6.x/reference/diagnostics), such as `KUBB_UNKNOWN` for an unexpected error. `position` is the file, line, and column in the spec. `issues` is where to report the crash of an extension. |
| `kubb:run:done`      | `{ duration, fileCount, warnings, status }`                                      | Last for each config. `duration` is in milliseconds. A failed one adds the count `errors`.                                                                                                                                       |

A config that Kubb refuses with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config) sends only its `kubb:diagnostic`, without a `kubb:run:start` or `kubb:run:done`.

The `status` of a done event is `success` or `failed`. Check it first, and TypeScript knows the fields that only a failed one has.

A field without a value is left out. Skip an event, a step, or a field you do not know, since a later version can add one.

Compare `event.type` with a name from `eventName`, such as `eventName.stepDone` for `kubb:step:done`. A package adds the names of its own events with `registerEventNames()` and types them in `Kubb.EventNameRegistry`. `@kubb/studio` adds `eventName.studioConnected` and three more this way.

### Event envelope {#envelope}

| Field       | Holds                                                            |
| ----------- | ---------------------------------------------------------------- |
| `type`      | The name of the event.                                           |
| `data`      | The payload from the table above.                                |
| `run`       | `{ id }`, the same for every config of one `Kubb.generate` call. |
| `timestamp` | When it was sent, in milliseconds since 1970.                    |

Paths are relative to the project root, except an `input` outside the root, which is sent as the config writes it. The URL in `input` has no query. The `args` and the output of a command can hold one, so keep tokens out of them. An event has no error stack, since that holds local paths.

### `createRun` {#create-run}

Make the run yourself to set its id or to send your own events between those of the build. `cancel()` stops the build at its next checkpoint, and `close()` ends `events`:

```typescript [build.ts]
import { createRun, eventName, Kubb } from '@kubb/core'
import config from './kubb.config.ts'

const run = createRun({ id: 'run-1' })
run.emit({ type: eventName.message, data: { level: 'info', message: 'Reading the spec' } })

for await (const { success } of Kubb.generate([config], { run })) console.log(success)
run.close()
```

### A slow reader {#slow-reader}

A reader never slows down or fails a build. Kubb keeps up to 1,024 events for it. When that is nearly full, Kubb drops progress and messages of level `info`. When other events fill it too, the `for await` loop over `events` throws, and the build goes on.

## Hooks

Add a listener before the build with `hook(name, handler)`. Kubb waits for it, and it returns a function that removes the listener:

```typescript [build.ts]
import { createKubb } from 'kubb'
import config from './kubb.config.ts'

const kubb = createKubb(config)
const remove = kubb.hooks.hook('kubb:plugins:done', ({ files }) => {
  console.log(`Writing ${files.length} files`)
})

await kubb.generate()
remove()
```

| Hook                  | Payload               | Called                                                                                                                  |
| --------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `kubb:plugins:start`  | `{ config, adapter }` | When the AST is ready, after every plugin's `setup` and before any template runs. Skipped when no adapter parsed input. |
| `kubb:plugins:done`   | `{ config, files }`   | After every plugin, before `output.clean` empties the output folder and Kubb writes.                                    |
| `kubb:file:processed` | `{ file }`            | After a file is printed, and written when its content changed. See [File hook payloads](#file-hook-payloads).           |

A listener reads the build and does not add to it. A listener that throws fails the build.

## Order {#order}

::lifecycle-timeline
::

One config sends its events and calls its hooks in this order:

```text
kubb:run:start
kubb:step:done       parse
  hook kubb:plugins:start
kubb:step:start      plugins
kubb:action:start    one per plugin
kubb:step:progress   plugins
kubb:action:done     one per plugin, after every finalize
kubb:step:done       plugins
  hook kubb:plugins:done
kubb:step:start      files
  hook kubb:file:processed, one per printed file
kubb:step:progress   files
kubb:step:done       files
kubb:diagnostic      one per problem of the build
kubb:step:start      format, then lint, then commands
kubb:action:start    one per command
kubb:action:output   one per line the command prints
kubb:action:done     one per command
kubb:step:done       each after its own commands
kubb:run:done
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
| `file.text`                 | The printed text, before Kubb trims it for the file and before any output pass. |

Kubb calls `kubb:file:processed` for every file with text, also for one it does not write: an unchanged file, or any file when [`output.write`](/docs/6.x/reference/configuration#outputwrite) is `false`. A file that prints as empty text gets no call.
