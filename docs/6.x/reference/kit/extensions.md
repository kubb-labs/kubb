---
layout: doc
title: defineExtension - Plugins and adapters
description: defineExtension in kubb/kit defines a plugin or an adapter. Covers meta, compatibility checks, plugin dependencies, and factory statics.
outline:
  - 2
  - 3
order: 13
navigation:
  title: Extensions
  icon: i-iconoir-puzzle
---

# Extensions

`defineExtension` from `kubb/kit` defines a plugin or an adapter, and returns a factory the config calls with the user's options.

## `defineExtension` {#define-extension}

`kind` picks the type of extension, and the other definition fields follow from it:

|                   | [Plugin](/docs/6.x/reference/kit/plugins)                                                 | [Adapter](/docs/6.x/reference/kit/adapters)                                                             |
| ----------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `kind`            | `'plugin'`                                                                                | `'adapter'`                                                                                             |
| Config field      | `plugins`                                                                                 | `adapter`                                                                                               |
| Definition fields | `meta`, `setup`, `dependencies`                                                           | `meta`, `setup`, `match`, `parse`, `read`, `upgrade`, `validate`                                        |
| Receives          | The user's options and the [setup context](/docs/6.x/reference/kit/plugins#setup-context) | `setup` gets the user's options and returns `{ options }`. `parse` gets the document and those options. |
| Returns           | The plugin's [parts](/docs/6.x/reference/kit/plugins#plugin-parts), from `setup`          | The nodes, from `parse`                                                                                 |
| Runs              | Once per build, after the adapter                                                         | First                                                                                                   |

## `meta` {#meta}

`meta` holds the extension's identity. Kubb reads the four fields below at runtime. Studio, the registry, and kubb.dev read the [manifest](/docs/6.x/reference/kit/manifest) instead.

```typescript [plugin-example.ts]
meta: { name: 'plugin-example', version: '1.0.0', compatibility: { kubb: '>=6.0.0', node: '>=24.11' } },
```

| Field           | Type                               | Description                                                                                    |
| --------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| `name`          | `string`                           | Required. Unique name, such as `'plugin-ts'`.                                                  |
| `version`       | `string`                           | Package version. [Dependents](#dependencies) check their range against it.                     |
| `compatibility` | `{ kubb?: string; node?: string }` | Semver ranges for `@kubb/core` and Node.js. See [Compatibility checks](#compatibility-checks). |
| `issues`        | `string`                           | Issue tracker URL. Kubb prints it as the `report:` link when the extension crashes.            |

`meta` also accepts `displayName`, `description`, `category`, `icon`, `media`, `tags`, and `docs`, which match the [manifest fields](/docs/6.x/reference/kit/manifest#fields). Import `version` from `package.json` and `compatibility` from `kubb-extension.json`, so each lives in one file, as [Import `compatibility` into `meta`](/docs/6.x/reference/kit/manifest#import-compatibility-into-meta) shows.

### Compatibility checks

Before any plugin runs, Kubb checks each extension's `meta.compatibility` against the running `@kubb/core` and Node.js. A mismatch fails with [`KUBB_INCOMPATIBLE_EXTENSION`](/docs/6.x/reference/diagnostics#kubb-incompatible-extension). `kubb add` checks the manifest's ranges before it installs.

- A prerelease is lower than its release, so `>=6.0.0` rejects `6.0.0-beta.1`.
- A canary build (`0.0.0-canary-*`) skips the `kubb` range.

## `dependencies` {#dependencies}

Only plugins take `dependencies`: the plugins one builds on, keyed by `meta.name`. Kubb runs them first.

```typescript [plugin-example.ts]
dependencies: {
  'plugin-ts': { version: '>=5.0.0' },
  'plugin-zod': { optional: true },
},
```

| Entry field | Type      | Description                                                                                      |
| ----------- | --------- | ------------------------------------------------------------------------------------------------ |
| `version`   | `string`  | Semver range the dependency's `meta.version` must satisfy, if it has one.                        |
| `optional`  | `boolean` | When `true`, a missing plugin is skipped, and an installed one still gets its `version` checked. |

Kubb checks the record before any plugin runs:

| Problem                                       | Result                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A required entry is missing from the config   | Fails with [`KUBB_MISSING_DEPENDENCY`](/docs/6.x/reference/diagnostics#kubb-missing-dependency)           |
| A `meta.version` is outside the entry's range | Fails with [`KUBB_INCOMPATIBLE_DEPENDENCY`](/docs/6.x/reference/diagnostics#kubb-incompatible-dependency) |
| The dependencies form a cycle                 | Fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options)   |

To pick dependencies from the user's options, pass a function. It receives the options and `{ config }`:

```typescript
dependencies: (options) => ({ 'plugin-ts': {}, ...(options.parser === 'faker' ? { 'plugin-faker': {} } : {}) }),
```

## Factory statics {#factory-statics}

Every factory carries `kind` and `meta`, so a tool can read them without calling the factory, as in `pluginExample.meta.name`. The extension the factory returns gets `name` (from `meta.name`), `meta`, and the user's raw `options`.

## Less common cases {#less-common-cases}

### Hand-written extensions {#hand-written-extensions}

A plugin or adapter object written by hand, not returned by a factory, needs a `meta` with a `name`. An adapter also needs a `name` of its own.

- An object without `meta.name` fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).
