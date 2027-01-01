---
layout: doc
title: Engine - Run Kubb from code with createKubb
description: 'The programmatic engine in the kubb package: createKubb for one config or an array, the Kubb instance and its generate method, GenerateResult, and Diagnostics.'
outline:
  - 2
  - 3
order: 10
navigation:
  title: Engine
  icon: i-iconoir-cpu
---

# Engine

`createKubb` from `kubb` runs Kubb from code. It has the same defaults as `kubb generate`, so a [config](/docs/6.x/reference/configuration) generates the same files as the CLI.

## `createKubb` {#createkubb}

```typescript [Signature]
function createKubb(config: UserConfig, options?: KubbOptions): Kubb
function createKubb(configs: Array<UserConfig>, options?: KubbOptions): MultiKubb
```

| You pass                              | `generate()` returns                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| One config                            | A promise of one [`GenerateResult`](#generateresult-fields)                                    |
| An [array of configs](#config-arrays) | An async generator, which yields one result per config. An array of one config also gives this |

| Option   | Type              | Does                                                                                                                              |
| -------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `run`    | `Run`             | Receives the [events](/docs/6.x/reference/kit/hooks#events). Make it with [`createRun`](/docs/6.x/reference/kit/hooks#create-run) |
| `signal` | `AbortSignal`     | Stops the build at the next safe checkpoint                                                                                       |
| `git`    | `GitInputOptions` | How Kubb fetches a git `input`                                                                                                    |

- `git.publicOnly: true` fetches over `https` and from public addresses only.
- `git.authorization` sends that `Authorization` header.

```typescript [build.ts]
import { createKubb } from 'kubb'
import { pluginTs } from '@kubb/plugin-ts'

const kubb = createKubb({ input: './petStore.yaml', output: { path: './gen' }, plugins: [pluginTs()] })
const { files } = await kubb.generate()
```

When the run fails, `generate()` throws an `AggregateError`. Each of its `errors` is a `Diagnostics.Error` with the `diagnostic` that failed.

Pass `throwOnError: false` to read the failure from the result:

```typescript [build.ts]
const result = await kubb.generate({ throwOnError: false })

if (!result.success) {
  console.error(result.diagnostics)
  process.exitCode = 1
}
```

> [!NOTE]
> An aborted `signal` or a canceled run rejects `generate()`, whatever `throwOnError` is.

::accordion

:::accordion-item{label="How do I run plugins without an adapter?"}
Use `createKubb` from `@kubb/core`, which adds no adapter. Only a config without an adapter can leave out `input`. Otherwise the build stops with [`KUBB_INPUT_REQUIRED`](/docs/6.x/reference/diagnostics#kubb-input-required).
:::

::

### `Kubb` instance members

| Member        | Type                                    | Description                                                                          |
| ------------- | --------------------------------------- | ------------------------------------------------------------------------------------ |
| `.generate()` | `(options?) => Promise<GenerateResult>` | Runs the build and the output passes                                                 |
| `.events`     | `AsyncIterable<KubbEvent>`              | [What happens while it builds](/docs/6.x/reference/kit/hooks#events), for one reader |
| `.on()`       | `(name, listener) => () => void`        | Adds a [listener](/docs/6.x/reference/kit/hooks#hooks) before `.generate()`          |
| `.cancel()`   | `(reason?) => void`                     | Stops the build at the next safe checkpoint                                          |
| `.config`     | `Config`                                | Read-only resolved config                                                            |

An instance has one run, so `events` ends with the first `.generate()`. To follow another build, call `createKubb` again. With your own `run`, `events` ends when you call [`run.close()`](/docs/6.x/reference/kit/hooks#create-run).

`.generate()` options:

::field-group

:::field{name="throwOnError" type="boolean"}
`false` returns a failed run as `success: false` instead of throwing. Default: `true`.
:::

::

A config without `output.path`, or with an unknown `output.format` or `output.lint` tool, fails with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config).

### An array of configs {#config-arrays}

Pass a [`defineConfig([...])` array](/docs/6.x/reference/configuration#multiple-configurations-array) to generate every config in one run, as `kubb generate` does. Read the results with `for await`:

```typescript [build.ts]
import { createKubb } from 'kubb'
import configs from './kubb.config.ts'

for await (const { success, kubb } of createKubb(configs).generate()) {
  if (!success) console.error(`${kubb.config.name} failed`)
}
```

- It builds and holds one config at a time, and yields each `GenerateResult` with its `kubb` instance.
- A config that fails has `success: false`, and the others still run. `error` holds what it threw outside its diagnostics.
- Only an aborted `signal` or a canceled run rejects.
- `.events`, `.on()`, and `.cancel()` cover all configs.
- `.generate({ only: index })` builds one config.

> [!WARNING]
> `await createKubb(configs).generate()` generates nothing, because the build starts with the loop. For all results at once, write `await Array.fromAsync(createKubb(configs).generate())`.

::accordion

:::accordion-item{label="What happens with configs that share a directory?"}

- Kubb first compares the configs with the same [`shared`](/docs/6.x/reference/configuration#shared) path. Each build writes its shared schemas there.
- With `only`, it still compares the config with the others, and never empties the shared directory.

:::

::

### `GenerateResult` fields {#generateresult-fields}

| Field         | Type                     | Description                                                                         |
| ------------- | ------------------------ | ----------------------------------------------------------------------------------- |
| `success`     | `boolean`                | `false` when the build or an output pass reported an error                          |
| `files`       | `Array<GeneratedFile>`   | The generated files, with their source as `text` when `output.write` is `false`     |
| `diagnostics` | `Array<Diagnostic>`      | Problems from the build, plus a `performance` diagnostic per plugin                 |
| `input`       | `InputNode \| undefined` | The parsed spec, or `undefined`                                                     |
| `document`    | `unknown`                | The source document the adapter parsed, such as bundled OpenAPI, or `undefined`     |
| `sources`     | `Array<string>`          | The files and URLs the adapter read. `undefined` if untracked or nothing was parsed |

## `Diagnostics` {#diagnostics}

`Diagnostics` from `kubb/kit` reports build problems. [Diagnostics](/docs/6.x/reference/diagnostics) lists every code. A problem has:

- Always: `code`, `severity` (`error`, `warning`, or `info`), and `message`.
- Sometimes: the `plugin` that produced it, `location`, `help`, `issues` URL, and the thrown error as `cause`.

| Member                                 | Does                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `Diagnostics.warn(message, options?)`  | Reports a warning                                                                          |
| `Diagnostics.info(message, options?)`  | Reports a note                                                                             |
| `Diagnostics.error(message, options?)` | Reports an error and continues. The build fails at the end                                 |
| `Diagnostics.Error`                    | The class to throw, which stops the plugin right away                                      |
| `Diagnostics.code`                     | The code catalog, such as `Diagnostics.code.refNotFound`                                   |
| `Diagnostics.report`                   | Reports a whole problem object, or returns `false` outside a build                         |
| `Diagnostics.hasError`                 | `true` when any diagnostic has `severity: 'error'`                                         |
| `Diagnostics.register`                 | Adds your own codes to `Diagnostics.code`, each with a `code`, `title`, `cause`, and `fix` |
| `Diagnostics.isError`                  | `true` for a `Diagnostics.Error`, also one from another copy of Kubb                       |

Type your own codes in `Kubb.DiagnosticRegistry`.

A script that shows or counts problems imports `Diagnostics` from `@kubb/core`. Add that package to your dependencies, in the same version as `kubb`. It also has:

| Member                      | Does                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `Diagnostics.from`          | Turns a thrown value into a problem, `KUBB_UNKNOWN` unless it is a `Diagnostics.Error` |
| `Diagnostics.errors`        | Returns the problems with `severity: 'error'`                                          |
| `Diagnostics.isProblem`     | Narrows to the `problem` kind                                                          |
| `Diagnostics.isPerformance` | Narrows to the `performance` kind, with a per-plugin `duration` in milliseconds        |
| `Diagnostics.count`         | Counts errors, warnings, and infos                                                     |
| `Diagnostics.explain`       | Returns a code's `title`, `cause`, and `fix`, or `undefined` for an unregistered code  |
| `Diagnostics.docsUrl`       | Returns a code's kubb.dev URL                                                          |

A message is enough, and Kubb adds the name of the plugin. The optional `options` are `code`, `help`, `location`, and `cause`:

```typescript [template.ts]
Diagnostics.warn('The enum "Status" has no values.')

throw new Diagnostics.Error('Could not find a definition for #/components/schemas/Pet.', {
  code: Diagnostics.code.refNotFound,
  location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
})
```
