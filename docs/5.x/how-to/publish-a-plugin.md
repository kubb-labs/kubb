---
layout: doc
title: Publish a plugin - npm and the Kubb registry
description: Package a Kubb plugin with a kubb-extension.json manifest and docs, publish it to npm or a GitHub release, and list it in the Kubb registry with a GitHub topic.
outline: [2, 3]
order: 4
navigation:
  title: Publish a plugin
  icon: i-iconoir-upload
---

# Publish a plugin

A registry plugin installs with `kubb add` and shows on [kubb.dev/extensions](/extensions) and in Studio. Adapters and parsers follow the same steps. Start from a tested plugin, such as the one from [Create a plugin](/docs/5.x/tutorials/creating-plugins).

> [!TIP]
> A package already on npm needs the manifest and `docs/` in a new published version before you [submit it](#submit-to-the-registry).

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
  "peerDependencies": { "kubb": "^5.0.0" }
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

- `exports` lists `kubb-extension.json` and `package.json`, since an `exports` map hides every other path.
- `repository` points to a GitHub repository you own or one in your organization.
- `kubb` or `@kubb/core` is a peer dependency, not bundled.
- A `preinstall`, `install`, or `postinstall` script needs an explanation in the overview.

## Add the manifest

Create `kubb-extension.json` at the package root. It tells the registry, `kubb add`, and Studio which factory to call:

```json [kubb-extension.json]
{
  "$schema": "https://kubb.dev/schemas/kubb-extension.json",
  "kind": "plugin",
  "name": "plugin-example",
  "export": "pluginExample",
  "displayName": "Example",
  "description": "Writes a comment per operation.",
  "maintainers": [{ "name": "Acme", "github": "acme" }],
  "compatibility": { "kubb": ">=5.8.3", "node": ">=22" }
}
```

Set `name` to the plugin's `meta.name` and `export` to the exported factory. Give `meta.compatibility` the same ranges so Kubb checks them at runtime too, or [import them from the manifest](/docs/5.x/reference/kit/manifest#import-compatibility-into-meta) with a bundler. [Extension manifest](/docs/5.x/reference/kit/manifest) lists every field.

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

Leave install commands out of the overview, since the page shows them and validation fails on them. [Extension docs](/docs/5.x/reference/kit/extension-docs) has the rules. Ship a license and a README with installation and a config example.

## Check the tarball

```shell [Terminal]
npm pack --dry-run
npm pack
```

`prepack` builds and tests first. The list should hold `dist/`, `kubb-extension.json`, `docs/`, and `package.json`, without fixtures, tests, or generated clients.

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

`kubb add` installs `github:<owner>/<repo>#<commit>`, so nothing builds on the user's machine. Commit the manifest, docs, and `dist/`, then create a release from that commit, where:

- The package sits at the repository root, and a scoped name uses your GitHub owner, such as `@acme/`.
- `main`, `module`, and `exports` point to committed files, and `files` lists them and `kubb-extension.json`.
- `package.json` has no `workspaces` and no `preinstall`, `install`, `postinstall`, `prepare`, `prepack`, `prepublish`, `publish`, or `build` script. Rename `build` to, say, `compile`, and drop `prepack`.
- The tag equals the version, with or without a leading `v`.

::::

:::

## Submit to the registry {#submit-to-the-registry}

Add the `kubb-extension` topic to your public GitHub repository:

```shell
gh repo edit --add-topic kubb-extension
```

Within 30 minutes, the registry lists each tagged folder that holds `kubb-extension.json` and `package.json` and isn't listed yet, with no pull request. Your id is `<owner>/<slug>`, and users can run `kubb add acme/kubb-plugin-example`. A version is listed only when its manifest and docs pass validation and it loads with install scripts off. If it fails, publish a fixed version, and the next run tries again.

To pin a version, or when you can't set topics on the repository, open a [submission issue](https://github.com/kubb-labs/registry/issues/new?template=submit-extension.yml) instead and enter one of these in **Source**:

| You have                                      | Enter                                                              |
| --------------------------------------------- | ------------------------------------------------------------------ |
| An npm package, pinning `latest` or a version | `kubb-plugin-example`, `kubb-plugin-example@1.0.0`, or its npm URL |
| An npm package's folder in a GitHub monorepo  | `https://github.com/acme/kubb-plugins/tree/main/packages/example`  |
| A GitHub release                              | `https://github.com/acme/kubb-plugin-example/tree/v1.0.0`          |

In **Categories**, tick each that fits. The first is the main one.

Within minutes, a workflow opens a review pull request and links it on your issue. If it reports a problem, fix it and edit the issue. Either way, your id is `<owner>/<slug>`.

Checks [validate the record and the docs](/docs/5.x/reference/kit/manifest#manifest-validation) and load your extension with install scripts off, then a maintainer reviews it against [`REVIEW.md`](https://github.com/kubb-labs/registry/blob/main/REVIEW.md). For changes, publish a fixed version and reply in the pull request, since editing the issue or the topics no longer resubmits. Within minutes of the merge, users run `kubb add acme/kubb-plugin-example`.

::

## Release a new version

`kubb add` keeps the pinned version until a Monday workflow moves the pin to the latest npm version or GitHub release, with the same review. After the merge, users get it with [`kubb update`](/docs/5.x/reference/commands/update).
