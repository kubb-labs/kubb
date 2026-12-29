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

The first beta of v6. Install it with `npm install kubb@beta` and follow [Upgrade from v5 to v6](/docs/6.x/migrate/from-v5).

### kubb

#### Breaking Changes

- Kubb needs Node.js 24.11 or later, or 26. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
- Every package is ESM only. `require('kubb')` still works, since Node.js 24 loads ESM with `require`. See [ESM only](/docs/6.x/migrate/from-v5#esm-only). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/cli

#### Bug Fixes

- `kubb add` lists only extensions that support the Kubb version of your project. ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/core

#### Breaking Changes

- Parsers are removed, including `@kubb/parser-ts`. Kubb ignores `parsers` in a config, so move the `extension` option to [`output.extension`](/docs/6.x/reference/configuration#outputextension). See [Parsers](/docs/6.x/migrate/from-v5#parsers). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/kit

#### Breaking Changes

- Every API that v5 [deprecated](/docs/5.x/reference/deprecations) is removed. A `setup` returns its parts, and hooks and templates read the build from `ctx`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
