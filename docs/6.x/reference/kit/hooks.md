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

A plugin uses neither. It writes files with [templates](/docs/6.x/reference/kit/templates) and [`finalize`](/docs/6.x/reference/kit/plugins#finalize).

## Events

An event is a plain JSON object with a `type` and `data`. [`createKubb`](/docs/6.x/reference/kit/engine#createkubb) returns an instance that sends them on `events` while it builds:

```typescript [build.ts]
import { createKubb } from 'kubb'
import config from './kubb.config.ts'

const kubb = createKubb(config)

async function report() {
  for await (const { type, data } of kubb.events) {
    if (type === 'kubb:action:done' && data.kind === 'plugin') console.log(`${data.name} finished in ${data.duration}ms`)
  }
}

const reporting = report().catch(console.error)
await kubb.generate()
await reporting
```

> [!IMPORTANT]
> Start to read `kubb.events` before you await `kubb.generate()`. It ends when the build is done.

- Skip an event, a step, or a field you do not know. A later version can add one.
- A field without a value is left out.
- To compare `event.type`, use a name from `eventName`, such as `eventName.stepDone` for `kubb:step:done`.

### Event types

Each event below shows the shape of its `data`. Several events share these fields:

- `step` is `parse`, `plugins`, `files`, `format`, `lint`, or `commands`, the `postGenerate` commands.
- `kind` is `plugin` or `command`.
- `duration` is in milliseconds.
- `status` is `success` or `failed`. Check it first, and TypeScript knows the fields that only a failed event has.

::field-group

:::field{name="kubb:run:start" type="{ name }"}
Once per config, before setup.
:::

:::field{name="kubb:step:start" type="{ step, total }"}
When a step begins, except `parse`. `total` counts the plugins to run or the files to write.
:::

:::field{name="kubb:step:progress" type="{ step, completed, total, items, nodes }"}
While `plugins` walks the spec, with the count of visited `nodes`, and as `files` are written, with their paths in `items`.
:::

:::field{name="kubb:step:done" type="{ step, title, input, adapter, nodeCounts, total, unchanged }"}
When a step ends. For `files`, `total` counts every file of the build, and `unchanged` those that already held the same content.
:::

:::field{name="kubb:action:start" type="{ id, kind, step, name, command, args }"}
Before a plugin or a command.
:::

:::field{name="kubb:action:output" type="{ id, line }"}
For each output line of a command.
:::

:::field{name="kubb:action:done" type="{ id, kind, step, name, command, duration, status }"}
After a plugin or a command, with its own time in `duration`. A failed one adds `error`, and a failed command its `exitCode`.
:::

:::field{name="kubb:message" type="{ level, message }"}
For a note of level `info`, or a warning of level `warn`.
:::

:::field{name="kubb:diagnostic" type="{ code, message, severity, location, position, help, plugin, issues, docsUrl }"}
For each problem:

- `code` is a [diagnostic code](/docs/6.x/reference/diagnostics), such as `KUBB_UNKNOWN` for an unexpected error.
- `position` is the file, line, and column in the spec.
- `issues` is where to report the crash of an extension.
:::

:::field{name="kubb:run:done" type="{ duration, fileCount, warnings, status }"}
Last for each config. A failed one adds the count `errors`.
:::

::

### Event envelope {#envelope}

| Field       | Holds                                             |
| ----------- | ------------------------------------------------- |
| `type`      | The name of the event.                            |
| `data`      | The payload of its type, listed above.            |
| `run`       | `{ id }`, the same for every config of one array. |
| `timestamp` | When it was sent, in milliseconds since 1970.     |

- Paths are relative to the project root. An `input` outside the root is sent as the config writes it.
- The URL in `input` has no query.
- An event has no error stack, since that holds local paths.

> [!WARNING]
> The `args` and the output of a command can hold a URL query. Keep tokens out of them.

#### `event.source` {#event-source}

An event in the process that sent it also has `source`, the object it was made from. JSON and copies leave it out, since it can hold local paths and secrets.

| Event              | `event.source`                                 |
| ------------------ | ---------------------------------------------- |
| `kubb:run:start`   | The `Config`.                                  |
| `kubb:diagnostic`  | The diagnostic, with its `cause`.              |
| `kubb:action:done` | The finished command, with its output.         |
| `kubb:run:done`    | `{ config, diagnostics }`, with every problem. |

### `createRun` {#create-run}

Make the run yourself to set its id, or to send your own events between those of the build:

```typescript [build.ts]
import { createKubb } from 'kubb'
import { createRun, eventName } from '@kubb/core'
import config from './kubb.config.ts'

const run = createRun({ id: 'run-1' })
run.emit({ type: eventName.message, data: { level: 'info', message: 'Reading the spec' } })

try {
  await createKubb(config, { run }).generate()
} finally {
  run.close()
}
```

- `run.cancel()` stops the build at its next checkpoint.
- `run.close()` ends `events`. Kubb never closes a run you made, even when the build fails.

## Hooks

Add a listener before the build with `kubb.on(name, listener)`, which returns a function that removes it. `run.on(name, listener)` does the same on a [run](#create-run). Kubb waits for the listener:

```typescript [build.ts]
import { createKubb } from 'kubb'
import config from './kubb.config.ts'

const kubb = createKubb(config)
const remove = kubb.on('kubb:plugins:done', ({ files }) => {
  console.log(`Writing ${files.length} files`)
})

await kubb.generate()
remove()
```

| Hook                  | Payload               | Called                                                             |
| --------------------- | --------------------- | ------------------------------------------------------------------ |
| `kubb:plugins:start`  | `{ config, adapter }` | After parsing and every plugin's `setup`, before any template runs |
| `kubb:plugins:done`   | `{ config, files }`   | After every plugin, before `output.clean` and the first write      |
| `kubb:file:processed` | `{ file }`            | After a file is printed, and written when its content changed      |

- A listener reads the build and does not add to it.
- A listener that throws fails the build.
- Kubb skips `kubb:plugins:start` when no adapter parsed input.
- Kubb calls `kubb:file:processed` for every file with text, also for one it does not write: an unchanged file, or any file when [`output.write`](/docs/6.x/reference/configuration#outputwrite) is `false`.
- Its `file` is the `FileNode`, and `file.text` the printed text, before Kubb trims it and before any output pass.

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

## The walk {#the-walk}

Kubb walks the input once, schemas before operations. A plugin's [templates](/docs/6.x/reference/kit/templates) run inside that walk.

- No hook stands for a node on its own. To act on each node, write a template.
- Each node reaches every plugin, in plugin order, before the walk moves on.
- A template that throws stops its plugin with `KUBB_PLUGIN_FAILED`, naming the node. Other plugins finish.
- A walk sends at most 100 `kubb:step:progress` events, however large the spec is.

## Less common cases {#less-common-cases}

::accordion

:::accordion-item{label="What happens when my reader is slow?"}
A reader never slows down or fails a build. Kubb keeps up to 1,024 events for it:

- When that is nearly full, Kubb drops progress and messages of level `info`.
- When other events fill it too, the `for await` loop over `events` throws, and the build goes on.
:::

:::accordion-item{label="Which events does an invalid config send?"}
Only its `kubb:diagnostic`, without a `kubb:run:start` or `kubb:run:done`. This is a config that Kubb refuses with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config).
:::

:::accordion-item{label="How does a package add its own event names?"}
It adds them with `registerEventNames()`, and types them in `Kubb.EventNameRegistry`. `@kubb/studio` adds `eventName.studioConnected` and three more this way.
:::

::
