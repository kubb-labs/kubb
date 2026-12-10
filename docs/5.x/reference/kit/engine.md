---
layout: doc
title: Engine - Run Kubb from code with createKubb
description: 'The programmatic engine in the kubb package: createKubb, the Kubb instance and its build methods, Kubb.generate, BuildOutput, and Diagnostics.'
outline:
  - 2
  - 3
order: 10
navigation:
  title: Engine
  icon: i-iconoir-cpu
---

# Engine

`createKubb` from `kubb` runs Kubb from code with the same defaults as `defineConfig`, so a [config](/docs/5.x/reference/configuration) generates the same files as the CLI.

## `createKubb` {#createkubb}

```typescript [Signature]
function createKubb(userConfig: UserConfig, options?: KubbOptions): Kubb
```

| Option    | Type                  | Does                                                                                                                        |
| --------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `hooks`   | `Hookable<KubbHooks>` | Shares one [hook](/docs/5.x/reference/kit/hooks) emitter between builds.                                                    |
| `signal`  | `AbortSignal`         | Stops the build at the next safe checkpoint.                                                                                |
| `harness` | `Harness`             | What the input may make Kubb read, from `createHarness`. Wins over the config's [`security`](/docs/5.x/reference/security). |

```typescript [build.ts]
import { createKubb } from 'kubb'
import { Diagnostics } from 'kubb/kit'
import { pluginTs } from '@kubb/plugin-ts'

const kubb = createKubb({ input: './petStore.yaml', output: { path: './gen' }, plugins: [pluginTs()] })
const { files, diagnostics } = await kubb.safeBuild()

if (Diagnostics.hasError(diagnostics)) process.exit(1)
```

> [!WARNING]
> `safeBuild()` does not throw when the pipeline fails, so check `Diagnostics.hasError` before using the files. Setup can still reject, such as when a plugin's `dependencies` callback throws or the signal aborts, so wrap it in `try`/`catch`.

`createKubb` from `@kubb/core` skips the `defineConfig` defaults, including the adapter, so only it runs without one, in plugin-only mode. A config with an adapter without `input` stops with [`KUBB_INPUT_REQUIRED`](/docs/5.x/reference/diagnostics#kubb-input-required).

### `Kubb` instance members

| Member                          | Type                                       | Description                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.safeBuild()`                  | `() => Promise<BuildOutput>`               | Runs the pipeline, collecting problems in `diagnostics`.                                                                                                                                  |
| `.build()`                      | `() => Promise<BuildOutput>`               | Runs `safeBuild()`, then throws an `AggregateError` of every error diagnostic.                                                                                                            |
| `.generate()`                   | `(options?) => Promise<GenerateResult>`    | Runs the `kubb:generation:*` and `kubb:setup:*` hooks, `safeBuild()`, and the output passes. Returns `{ success, files, diagnostics, input, document }` without throwing on build errors. |
| `.setup()`                      | `(options?) => Promise<void>`              | Sets up the driver and storage when a build method needs it. `{ lockfile: false }` skips `kubb-lock.json`.                                                                                |
| `.dispose()`                    | `() => void`                               | Releases the driver, like `using kubb = createKubb(config)`.                                                                                                                              |
| `.hooks`, `.config`, `.storage` | `Hookable<KubbHooks>`, `Config`, `Storage` | Read-only. The hook emitter (call `.hook(name, handler)` before a build), the resolved config, and the [storage](/docs/5.x/reference/kit/storage) backend, keyed by absolute path.        |
| `.driver`                       | driver handle                              | The plugin driver from `setup()` to build end. Throws outside it.                                                                                                                         |

`.generate()` options: `processOutput` replaces the output passes, `force` runs `output.format` and `output.lint` even when no file changed, and `lockfile: false` skips `kubb-lock.json`. `.setup()` and `.generate()` run `assertValidConfig(config)` from `kubb/kit`, which throws [`KUBB_INVALID_CONFIG`](/docs/5.x/reference/diagnostics#kubb-invalid-config) for a config without `output.path` or with an unknown `output.format` or `output.lint` tool.

### `Kubb.generate(configs)` {#kubb-generate}

The static `Kubb.generate` from `@kubb/core` runs `.generate()` for every config in a [`defineConfig([...])` array](/docs/5.x/reference/configuration#multiple-configurations-array), as `kubb generate` does. Its second argument takes `hooks`, `signal`, `harness`, `only`, and the `.generate()` options.

It builds and holds one config at a time and yields each `GenerateResult` with its `kubb` instance, for `for await`. A failing config has `success: false` and `error`, what it threw outside its diagnostics, and the others still run. Only an aborted `signal` rejects. Configs with the same [`shared`](/docs/5.x/reference/configuration#shared) path are compared first, and each build writes its shared schemas there. `{ only: index }` builds one config, still compared with the others, and never empties the shared directory.

### `BuildOutput` fields {#buildoutput-fields}

| Field              | Type                         | Description                                                                             |
| ------------------ | ---------------------------- | --------------------------------------------------------------------------------------- |
| `files`, `storage` | `Array<FileNode>`, `Storage` | The generated files and the storage backend.                                            |
| `diagnostics`      | `Array<Diagnostic>`          | Problems from the build, plus a `performance` diagnostic per plugin.                    |
| `input`            | `InputNode \| null`          | The parsed spec, or `null`.                                                             |
| `document`         | `unknown`                    | The source document the adapter parsed, such as bundled OpenAPI, or `null`.             |
| `sources`          | `Array<string>`              | The files and URLs the adapter read, or `undefined` if untracked or nothing was parsed. |
| `driver`           | driver handle                | Deprecated. The disposed plugin driver: only `plugins` and `config` keep their values.  |

## `Diagnostics` {#diagnostics}

`Diagnostics` from `kubb/kit` creates and narrows build problems. A problem has a `code`, a `severity` (`error`, `warning`, or `info`), a `message`, and the `plugin` that produced it, and optionally a `location`, `help`, `issues` URL, and the thrown error as `cause`. [Diagnostics](/docs/5.x/reference/diagnostics) lists every code.

| Member                                               | Does                                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Diagnostics.Error`, `code`                          | Error class that carries a problem diagnostic, and the code catalog, such as `Diagnostics.code.refNotFound`.                                      |
| `Diagnostics.report`                                 | Adds a diagnostic to the running build, or returns `false` outside one.                                                                           |
| `Diagnostics.from`                                   | Turns a thrown value into a problem, `KUBB_UNKNOWN` unless it is a `Diagnostics.Error`.                                                           |
| `Diagnostics.hasError`                               | `true` when any diagnostic has `severity: 'error'`.                                                                                               |
| `Diagnostics.isProblem`, `isPerformance`, `isUpdate` | Narrow to the `problem` kind, the `performance` kind with a per-plugin `duration` in milliseconds, or the `update` kind for a newer Kubb version. |
| `Diagnostics.count`                                  | Counts errors, warnings, and infos.                                                                                                               |
| `Diagnostics.explain`, `docsUrl`                     | Return a code's catalog entry (`title`, `cause`, and `fix`) or its kubb.dev URL.                                                                  |

Throw a `Diagnostics.Error` instead of an `Error` to give a stable code, severity, and location:

```typescript [adapter.ts]
throw new Diagnostics.Error({
  code: Diagnostics.code.refNotFound,
  severity: 'error',
  message: 'Could not find a definition for #/components/schemas/Pet.',
  location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
})
```
