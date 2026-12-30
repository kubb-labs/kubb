---
layout: doc
title: Engine - Run Kubb from code with createKubb
description: 'The programmatic engine in the kubb package: createKubb, the Kubb instance and its generate method, Kubb.generate, GenerateResult, and Diagnostics.'
outline:
  - 2
  - 3
order: 10
navigation:
  title: Engine
  icon: i-iconoir-cpu
---

# Engine

`createKubb` from `kubb` runs Kubb from code with the same defaults as `defineConfig`, so a [config](/docs/6.x/reference/configuration) generates the same files as the CLI.

## `createKubb` {#createkubb}

```typescript [Signature]
function createKubb(userConfig: UserConfig, options?: KubbOptions): Kubb
```

| Option   | Type                  | Does                                                                                                                                                       |
| -------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hooks`  | `Hookable<KubbHooks>` | Shares one [hook](/docs/6.x/reference/kit/hooks#hooks) emitter between builds.                                                                             |
| `run`    | `Run`                 | Receives the [events](/docs/6.x/reference/kit/hooks#events) of the build. Make it with [`createRun`](/docs/6.x/reference/kit/hooks#create-run).            |
| `signal` | `AbortSignal`         | Stops the build at the next safe checkpoint.                                                                                                               |
| `git`    | `GitInputOptions`     | How Kubb fetches a git `input`. `publicOnly: true` fetches over `https` and from public addresses only. `authorization` sends that `Authorization` header. |

```typescript [build.ts]
import { createKubb } from 'kubb'
import { pluginTs } from '@kubb/plugin-ts'

const kubb = createKubb({ input: './petStore.yaml', output: { path: './gen' }, plugins: [pluginTs()] })
const { files } = await kubb.generate()
```

`generate()` throws an `AggregateError` when the run fails. Each entry of its `errors` is a `Diagnostics.Error` with the `diagnostic` that failed. Pass `throwOnError: false` to read the failure from the result:

```typescript [build.ts]
const result = await kubb.generate({ throwOnError: false })

if (!result.success) {
  console.error(result.diagnostics)
  process.exitCode = 1
}
```

> [!NOTE]
> An aborted `signal` or a canceled run rejects `generate()`, whatever `throwOnError` is.

`createKubb` from `@kubb/core` skips the `defineConfig` defaults, including the adapter, so only it runs without one, in plugin-only mode. A config with an adapter without `input` stops with [`KUBB_INPUT_REQUIRED`](/docs/6.x/reference/diagnostics#kubb-input-required).

### `Kubb` instance members

| Member              | Type                                    | Description                                                                                             |
| ------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `.generate()`       | `(options?) => Promise<GenerateResult>` | Runs the build and the output passes, and sends their events.                                           |
| `.hooks`, `.config` | `Hookable<KubbHooks>`, `Config`         | Read-only. The hook emitter (call `.hook(name, handler)` before `.generate()`) and the resolved config. |

`.generate()` options:

| Option          | Type       | Does                                                                                   |
| --------------- | ---------- | -------------------------------------------------------------------------------------- |
| `throwOnError`  | `boolean`  | `false` returns a failed run as `success: false` instead of throwing. Default: `true`. |
| `processOutput` | `function` | Replaces the output passes.                                                            |
| `force`         | `boolean`  | Runs `output.format` and `output.lint` even when no file changed.                      |
| `lockfile`      | `boolean`  | `false` skips `kubb-lock.json`. Default: `true`.                                       |

`.generate()` fails with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config) for a config without `output.path` or with an unknown `output.format` or `output.lint` tool. `assertValidConfig(config)` from `kubb/kit` runs the same check.

### `Kubb.generate(configs)` {#kubb-generate}

The static `Kubb.generate` from `@kubb/core` runs `.generate()` for every config in a [`defineConfig([...])` array](/docs/6.x/reference/configuration#multiple-configurations-array), as `kubb generate` does. Its second argument takes `hooks`, `signal`, `git`, `run`, `only`, and the `.generate()` options except `throwOnError`.

It builds and holds one config at a time and yields each `GenerateResult` with its `kubb` instance, for `for await`. A failing config has `success: false` and `error`, what it threw outside its diagnostics, and the others still run. Only an aborted `signal` or a canceled run rejects. Configs with the same [`shared`](/docs/6.x/reference/configuration#shared) path are compared first, and each build writes its shared schemas there. `{ only: index }` builds one config, still compared with the others, and never empties the shared directory.

What `Kubb.generate` returns also has `events`, [what happens while it builds](/docs/6.x/reference/kit/hooks#events), and `cancel()`, which stops it at the next safe checkpoint. The results it yields have neither.

### `GenerateResult` fields {#generateresult-fields}

| Field         | Type                   | Description                                                                             |
| ------------- | ---------------------- | --------------------------------------------------------------------------------------- |
| `success`     | `boolean`              | `false` when the build or an output pass reported an error.                             |
| `files`       | `Array<GeneratedFile>` | The generated files, each with its source as `text` when `output.write` is `false`.     |
| `diagnostics` | `Array<Diagnostic>`    | Problems from the build, plus a `performance` diagnostic per plugin.                    |
| `input`       | `InputNode \| null`    | The parsed spec, or `null`.                                                             |
| `document`    | `unknown`              | The source document the adapter parsed, such as bundled OpenAPI, or `null`.             |
| `sources`     | `Array<string>`        | The files and URLs the adapter read, or `undefined` if untracked or nothing was parsed. |

## `Diagnostics` {#diagnostics}

`Diagnostics` from `kubb/kit` creates and narrows build problems. A problem has a `code`, a `severity` (`error`, `warning`, or `info`), a `message`, and the `plugin` that produced it, and optionally a `location`, `help`, `issues` URL, and the thrown error as `cause`. [Diagnostics](/docs/6.x/reference/diagnostics) lists every code.

| Member                                               | Does                                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Diagnostics.Error`, `code`                          | Error class that carries a problem diagnostic, and the code catalog, such as `Diagnostics.code.refNotFound`.                                      |
| `Diagnostics.report`                                 | Adds a diagnostic to the running build, or returns `false` outside one.                                                                           |
| `Diagnostics.from`                                   | Turns a thrown value into a problem, `KUBB_UNKNOWN` unless it is a `Diagnostics.Error`.                                                           |
| `Diagnostics.hasError`                               | `true` when any diagnostic has `severity: 'error'`.                                                                                               |
| `Diagnostics.isProblem`, `isPerformance`, `isUpdate` | Narrow to the `problem` kind, the `performance` kind with a per-plugin `duration` in milliseconds, or the `update` kind for a newer Kubb version. |
| `Diagnostics.count`                                  | Counts errors, warnings, and infos.                                                                                                               |
| `Diagnostics.explain`, `docsUrl`                     | Return a code's `title`, `cause`, and `fix` (`undefined` for a code that is not registered), or its kubb.dev URL.                                 |
| `Diagnostics.register`                               | Adds your own codes to `Diagnostics.code`, each with a `code`, `title`, `cause`, and `fix`. Type them in `Kubb.DiagnosticRegistry`.               |

Throw a `Diagnostics.Error` instead of an `Error` to give a stable code, severity, and location:

```typescript [adapter.ts]
throw new Diagnostics.Error({
  code: Diagnostics.code.refNotFound,
  severity: 'error',
  message: 'Could not find a definition for #/components/schemas/Pet.',
  location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
})
```
