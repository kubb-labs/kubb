---
layout: doc
title: Publish a plugin - npm and the Kubb registry
description: Package a Kubb plugin with a kubb-extension.json manifest and docs, publish it to npm or a GitHub release, and submit it to the Kubb registry.
outline: [2, 3]
order: 4
navigation:
  title: Publish a plugin
  icon: i-iconoir-upload
---

# Publish a plugin

A registry plugin installs with `kubb add`, and shows on [kubb.dev/extensions](/extensions) and in Studio. Start from a tested plugin, such as the one from [Create a plugin](/docs/6.x/tutorials/creating-plugins). Adapters follow the same steps.

> [!TIP]
> Is your package already on npm? Publish a new version with the manifest and `docs/` before you [submit it](#submit-to-the-registry).

::steps{level="2"}

## Build the package

Export the factory. A `.js` extension on relative imports lets the compiled ESM run in Node:

```typescript [src/index.ts]
export { pluginExample } from './plugin.js'
```

Add these `package.json` fields, with a package name you own, and a TypeScript build config:

:::code-tree{defaultValue="package.json"}

```json [package.json]
{
  "name": "kubb-plugin-example",
  "version": "1.0.0",
  "type": "module",
  "files": ["dist", "kubb-extension.json", "docs"],
  "repository": { "type": "git", "url": "https://github.com/acme/kubb-plugin-example" },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run src/plugin.test.ts",
    "prepack": "npm run build && npm test"
  },
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./kubb-extension.json": "./kubb-extension.json",
    "./package.json": "./package.json"
  },
  "peerDependencies": { "kubb": "^6.0.0" }
}
```

```json [tsconfig.json]
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "declaration": true,
    "skipLibCheck": true,
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/index.ts", "src/plugin.ts"]
}
```

:::

| Field              | Rule                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `exports`          | Lists `kubb-extension.json` and `package.json`, since the map hides every other path                                             |
| `repository`       | A GitHub repository of yours, or of your organization                                                                            |
| `peerDependencies` | Holds `kubb` or `@kubb/core`, which you do not bundle. See also [Support v5 and v6](/docs/6.x/migrate/from-v5#support-v5-and-v6) |
| `scripts`          | Explain a `preinstall`, `install`, or `postinstall` script in the overview                                                       |

:::accordion

::::accordion-item{label="tsc stops with TS2883 in a pnpm project"}
The project cannot resolve the types of `@kubb/core`. Annotate the factory with the `PluginFactory` type:

```typescript [src/plugin.ts]
import { defineExtension, type PluginFactory } from 'kubb/kit'

export const pluginExample: PluginFactory = defineExtension({
  // ...
})
```

For a plugin with options, pass its type, as in `PluginFactory<PluginExample>`. Without it, callers lose the check on those options.
::::

:::

## Add the manifest

Create `kubb-extension.json` at the package root:

```json [kubb-extension.json]
{
  "$schema": "https://kubb.dev/schemas/kubb-extension.json",
  "kind": "plugin",
  "name": "plugin-example",
  "export": "pluginExample",
  "displayName": "Example",
  "description": "Writes a comment per operation.",
  "maintainers": [{ "name": "Acme", "github": "acme" }],
  "compatibility": { "kubb": ">=6.0.0", "node": ">=24.11" }
}
```

- `name` is the plugin's `meta.name`, and `export` the exported factory.
- Give `meta.compatibility` the same ranges, so Kubb checks them at runtime too. With a bundler, [import them](/docs/6.x/reference/kit/manifest#import-compatibility-into-meta).
- [Extension manifest](/docs/6.x/reference/kit/manifest) lists every field.

## Write the docs {#write-the-docs}

Create `docs/` next to the manifest. kubb.dev renders it as the extension's page:

```tree
docs/
├── overview.md      required
├── options.md       optional, option reference
└── guides/<id>.md   optional, one per task
```

Start each file with a `#` title and a one-paragraph description:

```md [docs/overview.md]
# Example

Writes a comment per operation.

## Setup

Runs on its own and needs no other plugin.
```

- Leave install commands out of the overview. The page shows them, and validation fails on them.
- Ship a license, and a README with installation and a config example.
- [Extension docs](/docs/6.x/reference/kit/extension-docs) has the rules.

## Check the tarball

```shell [Terminal]
npm pack --dry-run
npm pack
```

`prepack` builds and tests first. Check the list:

- It has `dist/`, `kubb-extension.json`, `docs/`, `package.json`, the README, and the license.
- It has no fixtures, tests, or generated clients.

## Publish a version

:::tabs

::::tabs-item{label="npm"}

Bump the version, then publish:

```shell [Terminal]
npm login
npm publish --access public
```

::::

::::tabs-item{label="GitHub release"}

`kubb add` installs `github:<owner>/<repo>#<commit>`, so nothing builds on the user's machine. Commit the manifest, docs, and `dist/`, then create a release from that commit:

- The tag equals the version, with or without a leading `v`.
- The package sits at the repository root, and a scoped name uses your GitHub owner, such as `@acme/`.
- `main`, `module`, and `exports` point to committed files, and `files` lists them and `kubb-extension.json`.

> [!WARNING]
> `package.json` cannot have:
>
> - `workspaces`.
> - A `preinstall`, `install`, `postinstall`, `prepare`, `prepack`, `prepublish`, `publish`, or `build` script. Rename `build`, such as to `compile`, and drop `prepack`.

::::

:::

## Submit to the registry {#submit-to-the-registry}

Open a [submission issue](https://github.com/kubb-labs/registry/issues/new?template=submit-extension.yml) and enter one of these in **Source**:

| You have                                      | Enter                                                              |
| --------------------------------------------- | ------------------------------------------------------------------ |
| An npm package, pinning `latest` or a version | `kubb-plugin-example`, `kubb-plugin-example@1.0.0`, or its npm URL |
| An npm package's folder in a GitHub monorepo  | `https://github.com/acme/kubb-plugins/tree/main/packages/example`  |
| A GitHub release of a package not on npm      | `https://github.com/acme/kubb-plugin-example/tree/v1.0.0`          |

In **Categories**, tick each that fits. The first is the main one. Then:

1. Within minutes, a workflow opens a review pull request and links it on your issue. If it reports a problem, fix it and edit the issue.
2. Checks [validate the manifest and the docs](/docs/6.x/reference/kit/manifest#manifest-validation), and load your extension. They turn install scripts off, and call the factory without options.
3. A maintainer reviews it against [`REVIEW.md`](https://github.com/kubb-labs/registry/blob/main/REVIEW.md). For changes, publish a fixed version and reply in the pull request. Editing the issue no longer resubmits.
4. Within minutes of the merge, users run `kubb add acme/kubb-plugin-example`.

> [!NOTE]
> Your id is `<owner>/<slug>`: the GitHub owner in lowercase, and the package name without its scope. The slug takes only lowercase letters and digits, joined by single hyphens.

::

## Release a new version

1. Publish it. `kubb add` keeps installing the pinned version.
2. On Monday, a workflow opens a pull request that moves the pin to npm `latest` or the latest GitHub release, with the same review.
3. After the merge, users get it with [`kubb update`](/docs/6.x/reference/commands/update).
