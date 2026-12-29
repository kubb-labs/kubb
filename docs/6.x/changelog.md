---
title: Changelog
description: Track all updates, features, and improvements to Kubb
layout: doc
sidebar: false
pageClass: changelog
outline: 2
---

# Changelog

The [v5 changelog](/docs/5.x/changelog) holds the releases before v6.

## v6.0.0-beta.0 — Dec 29, 2026

The first beta of v6, on npm under the `beta` tag. A `kubb.config.ts` without `parsers` and custom code needs no change. Follow [Upgrade from v5 to v6](/docs/6.x/migrate/from-v5).

### kubb

#### Breaking Changes

- Every Kubb package requires Node.js 24.11 or later, or 26. Node.js 22, 23 and 25 no longer work. Update your project, CI and Docker images. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
- Every Kubb package is ESM only. `require('kubb')` still works, since Node.js 24 loads ESM with `require`. Loading a `.cjs` file by its path, such as `kubb/dist/index.cjs`, does not. See [ESM only](/docs/6.x/migrate/from-v5#esm-only). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
- Every API that v5 deprecated is gone. All replacements work in v5, so switch before you upgrade. See [Deprecations](/docs/5.x/reference/deprecations). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/cli

#### Features

- The list in `kubb add` shows only extensions that support your Kubb and Node.js versions. ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/core

#### Breaking Changes

- Kubb ignores `parsers` in the config, and `@kubb/parser-ts` is no longer needed. Set [`output.extension`](/docs/6.x/reference/configuration#outputextension) in place of the parser's `extension` option. A custom parser has no replacement. See [Parsers](/docs/6.x/migrate/from-v5#parsers). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/kit

#### Breaking Changes

- `setup` of a plugin returns its [parts](/docs/6.x/reference/kit/plugins#plugin-parts), such as `{ options, templates: [template] }`, in place of calls like `this.addTemplate(template)`. ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
- Hooks and templates read the build from [`ctx`](/docs/6.x/reference/kit/context), not from `this`. v5 shows no warning for `this`, so search your plugin for it. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/ast

#### Breaking Changes

- `ImportNode`, `ExportNode` and `SourceNode` drop their deprecated fields, such as `isTypeOnly`, `asAlias` and `isExportable`. Use `names`, `space` and `export`. See [Deprecations](/docs/5.x/reference/deprecations#kubb-ast). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
