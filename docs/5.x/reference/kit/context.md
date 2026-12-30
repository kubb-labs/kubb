---
layout: doc
title: Context - How plugin code reads the build with ctx
description: 'Reference for ctx, the object Kubb passes to plugin code: which context setup, hooks, templates and the printer factory get, and how a helper or a test uses it.'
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

| Code                                                                                                     | `ctx`                                                                     |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `setup`, as second argument, and `kubb:plugin:setup`                                                     | The [setup context](/docs/5.x/reference/kit/plugins#setup-context)        |
| [`finalize`](/docs/5.x/reference/kit/plugins#finalize), and other [hooks](/docs/5.x/reference/kit/hooks) | The visit context                                                         |
| Template `render` and the `kubb:generate:*` events                                                       | The [template context](/docs/5.x/reference/kit/templates#templatecontext) |
| The [printer factory](/docs/5.x/reference/kit/plugins#printer)                                           | The printer context                                                       |

- The visit context holds `config`, `plugin`, `plugins`, `memo`, `hooks`, `requirePlugin`, `getResolver`, `upsertFile`, and the other visit hook members. A plugin has one per build.
- The printer context adds `resolver`, per-node `options`, and `from` to the visit context.
- The template context adds `printer` and `file` to the printer context.

## Shared helpers {#shared-helpers}

A helper that reads the build takes `ctx`. Type it with the members the helper uses, so every context that has them fits:

```typescript [typeName.ts]
import type { ast, KitVisitContext } from 'kubb/kit'

type Options = { ctx: Pick<KitVisitContext, 'getResolver'>; node: ast.SchemaNode }

export function typeName({ ctx, node }: Options): string {
  return ctx.getResolver('plugin-ts').name(node.name ?? '')
}
```

## Hooks {#hooks}

Every hook gets `ctx` as its last argument, after the hook's payload. In `kubb:plugin:setup` it is the setup context, which has no `getResolver`:

```typescript [hooks.ts]
const hooks = {
  'kubb:plugins:end'({ files }, ctx) {
    const resolver = ctx.getResolver('plugin-ts')
    // ...
  },
}
```

It is always the context of the plugin that defines the hook, also when another plugin causes the event. The `kubb:generate:*` events are the exception: they pass the template context of the plugin that wrote the node.

## In tests {#in-tests}

A template is a plain object, so a test calls its `render` with a `ctx` that has the members the template reads:

```typescript [typeSchema.test.ts]
const files = await typeSchema.render(node, ctx)
```
