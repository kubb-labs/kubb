---
layout: doc
title: Context - How plugin code reads the build with ctx
description: 'Reference for ctx, the object Kubb passes to plugin code: which context setup, finalize, templates and the printer factory get, and how a helper or a test uses it.'
outline:
  - 2
  - 3
order: 12
navigation:
  title: Context
  icon: i-iconoir-mirror
---

# Context

Kubb passes the build to plugin code as `ctx`: the config, the other plugins and their resolvers, and a cache.

## Where code runs {#where-code-runs}

| Code                                                                       | `ctx`                                                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `setup`, as second argument                                                | The [setup context](/docs/6.x/reference/kit/plugins#setup-context)        |
| [`finalize`](/docs/6.x/reference/kit/plugins#finalize), as second argument | The visit context                                                         |
| Template `render`                                                          | The [template context](/docs/6.x/reference/kit/templates#templatecontext) |
| The [printer factory](/docs/6.x/reference/kit/plugins#printer)             | The printer context                                                       |

A plugin has one visit context per build, with these members:

| About       | Members                                                          |
| ----------- | ---------------------------------------------------------------- |
| Build       | `config`, `root`, `adapter`, `signal`, `memo`                    |
| Input       | `meta`, `schemas`, `operations`                                  |
| Plugins     | `plugin`, `plugins`, `getPlugin`, `requirePlugin`, `getResolver` |
| Files       | `getFile`, `addFile`, `upsertFile`, `dispatch`                   |
| Diagnostics | `info`, `warn`, `error`                                          |

- The printer context adds `resolver`, per-node `options`, and `from`.
- The template context adds `printer` and `file` to the printer context.

[`TemplateContext`](/docs/6.x/reference/kit/templates#templatecontext) describes each member.

> [!NOTE]
> Without an adapter, no template runs. `finalize` does, with `ctx.adapter` as `null`, and empty `ctx.schemas` and `ctx.operations`.

## Shared helpers {#shared-helpers}

A helper that reads the build takes `ctx`. Type only the members it uses, so every context that has them fits:

```typescript [typeName.ts]
import type { ast, KitVisitContext } from 'kubb/kit'

type Options = { ctx: Pick<KitVisitContext, 'getResolver'>; node: ast.SchemaNode }

export function typeName({ ctx, node }: Options): string {
  return ctx.getResolver('plugin-ts').name(node.name ?? '')
}
```

## In tests {#in-tests}

A template is a plain object, so a test calls its `render` with a `ctx` that has the members the template reads:

```typescript [typeSchema.test.ts]
const output = await typeSchema.render(node, ctx)
```

The test gets what `render` returned: the `FileNode`s, or a JSX element. [`renderJsx`](/docs/6.x/reference/jsx#renderjsx) turns an element into `FileNode`s.
