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

| Option    | Type                  | Does                                                                                                                          |
| --------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `hooks`   | `Hookable<KubbHooks>` | Shares one [hook](/docs/6.x/reference/kit/hooks) emitter between builds.                                                      |
| `signal`  | `AbortSignal`         | Stops the build at the next safe checkpoint.                                                                                  |
| `harness` | `Harness`             | Decides which files and hosts a `$ref` may read. Without one, a `$ref` reads any. See [Limit what a spec may read](#harness). |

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
> An aborted `signal` and a `kubb:generation:*` listener that throws reject `generate()`, whatever `throwOnError` is.

`createKubb` from `@kubb/core` skips the `defineConfig` defaults, including the adapter, so only it runs without one, in plugin-only mode. A config with an adapter without `input` stops with [`KUBB_INPUT_REQUIRED`](/docs/6.x/reference/diagnostics#kubb-input-required).

### Limit what a spec may read {#harness}

Pass a `harness` when someone else picks the spec. Kubb asks it for every file and URL a `$ref` names, and for a URL input. This one reads files in the project folder and one host:

```typescript [generate.ts]
import { readFile, realpath } from 'node:fs/promises'
import { sep } from 'node:path'
import { createKubb } from 'kubb'
import { Diagnostics, type Harness } from 'kubb/kit'
import config from './kubb.config.ts'

const project = await realpath(process.cwd())
const hosts = ['specs.example.com']

function refuse(target: string): never {
  throw new Diagnostics.Error({ code: 'KUBB_ACCESS_REFUSED', severity: 'error', message: `Refused ${target}.` })
}

const harness: Harness = {
  async read(file) {
    const real = await realpath(file)
    return real.startsWith(project + sep) ? readFile(real, 'utf8') : refuse(file)
  },
  async fetch(url, options) {
    return harness.allows(url) ? fetch(url, { ...options, redirect: 'error' }) : refuse(`${url}`)
  },
  allows: (url) => hosts.includes(new URL(url).host),
  withFolder: () => harness,
}

await createKubb(config, { harness }).generate()
```

| Member       | Called for                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `read`       | Each local `$ref` file. Returns its text.                                                                        |
| `fetch`      | A URL input and each `$ref` URL. Handle redirects here, since Kubb does not see them.                            |
| `allows`     | The host of an `https` git input, before Kubb runs `git`.                                                        |
| `withFolder` | A git input. Return a harness that also reads the checkout `folder`, or the same one to refuse its `$ref` files. |

### `Kubb` instance members

| Member              | Type                                    | Description                                                                                             |
| ------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `.generate()`       | `(options?) => Promise<GenerateResult>` | Runs the `kubb:generation:*` and `kubb:setup:*` hooks, the build, and the output passes.                |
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

The static `Kubb.generate` from `@kubb/core` runs `.generate()` for every config in a [`defineConfig([...])` array](/docs/6.x/reference/configuration#multiple-configurations-array), as `kubb generate` does. Its second argument takes `hooks`, `signal`, `harness`, `only`, and the `.generate()` options except `throwOnError`.

It builds and holds one config at a time and yields each `GenerateResult` with its `kubb` instance, for `for await`. A failing config has `success: false` and `error`, what it threw outside its diagnostics, and the others still run. Only an aborted `signal` rejects. Configs with the same [`shared`](/docs/6.x/reference/configuration#shared) path are compared first, and each build writes its shared schemas there. `{ only: index }` builds one config, still compared with the others, and never empties the shared directory.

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
