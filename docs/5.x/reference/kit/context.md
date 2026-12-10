---
layout: doc
title: Context - this, ctx and useKubb() in every hook
description: 'Reference for the context Kubb passes to plugin code: what this, the ctx argument and useKubb() are in each hook, which composables work where, and withContext.'
outline:
  - 2
  - 3
order: 12
navigation:
  title: Context
  icon: i-iconoir-mirror
---

# Context

Kubb runs every plugin hook with one context object. In each hook, `this`, the `ctx` argument, and `useKubb()` are that object, also after an `await`, so composables work in every hook, not only in `setup`.

## Where code runs {#where-code-runs}

| Code                                                                                             | Context                                                                                                      |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `setup` and `kubb:plugin:setup`                                                                  | The [setup context](/docs/5.x/reference/kit/plugins#setup-context)                                           |
| `kubb:build:start`, `kubb:plugin:start`, `kubb:plugin:end`, `kubb:plugins:end`, `kubb:build:end` | The plugin's visit context                                                                                   |
| [Visit hooks](/docs/5.x/reference/kit/hooks#visit-hooks)                                         | The plugin's visit context                                                                                   |
| Events fired inside a hook with `ctx.hooks.callHook(...)`                                        | The context of the hook that fired them                                                                      |
| Template `render` and the `kubb:generate:*` events                                               | The [template context](/docs/5.x/reference/kit/templates#templatecontext)                                    |
| The printer factory                                                                              | The printer context                                                                                          |
| [Printer handlers](/docs/5.x/reference/kit/ast#printer-handlers-and-context)                     | `this` and `ctx`: the printer context, with `transform` and `base`. `useKubb()`: the template context.       |
| [Macro callbacks](/docs/5.x/reference/kit/ast#macro-options-and-callbacks)                       | `this` and `ctx`: the walk context, with the node's `parent`. `useKubb()`: the running hook's visit context. |

A plugin has one visit context per build, shared by its bus and visit hooks, so a value set in `kubb:build:start` is there in `kubb:plugin:visit:schema`.

- The visit context holds `config`, `plugin`, `memo`, `hooks`, `requirePlugin`, `upsertFile`, and the other visit hook members.
- The setup context adds `options`, `setOptions`, and `injectFile` to the members every context has.
- The template context adds `resolver`, `getResolver(name)`, per-node `options`, `printer`, `file`, and `from` to the visit context.

## Composables {#composables}

Use composables for plugin-level concepts in `setup`, and read `ctx` for the rest. Outside every hook, a composable that needs a context throws [`KUBB_NO_CONTEXT`](/docs/5.x/reference/diagnostics#kubb-no-context).

| Composable                                                                                 | Works in                                                                               |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `useKubb()`, `tryUseKubb()`                                                                | Any hook. `tryUseKubb()` returns `undefined` outside one instead of throwing.          |
| `useConfig()`, `requirePlugin(name)`                                                       | Any hook.                                                                              |
| `memo(key, fn)`, `memo.get`, `memo.set`, `memo.has`                                        | Any hook, with the running hook's build memo.                                          |
| `memo(store, key, fn)`                                                                     | Anywhere, caching in the given store.                                                  |
| `getResolver(name)`                                                                        | Any hook. Outside one, pass a memo: `getResolver(name, memo)`.                         |
| `setOptions()`, `useOptions()`, `injectFile()`                                             | `setup` and `kubb:plugin:setup`. Elsewhere they throw `KUBB_NO_CONTEXT`.               |
| `addTemplate()`, `setResolver()`, `addMacro()`, `setMacros()`, `setPrinter()`, `provide()` | `setup` and `kubb:plugin:setup` of a `kubb/kit` plugin, also as setup context methods. |

```typescript [plugin.ts]
import { getResolver, memo } from 'kubb/kit'

const hooks = {
  'kubb:plugin:visit:schema'(node) {
    const names = memo('plugin-example:names', () => new Set<string>())
    if (node.name) names.add(getResolver('plugin-ts').name(node.name))
  },
}
```

## `withContext` {#withcontext}

```typescript [Signature]
function withContext<TContext extends object, TResult>(ctx: TContext, fn: (this: TContext, ctx: TContext) => TResult): TResult
```

`withContext` runs `fn` with `ctx` as its `this`, its argument, and `useKubb()`, also after an `await`, so composables work in `fn`. It returns what `fn` returns.

### In tests {#in-tests}

A plugin test can call a template or hook through `withContext` instead of `kubbContext.run`, so code that reads `this` or `useKubb()` sees the test context:

```typescript [template.test.ts]
import { withContext } from 'kubb/kit'

const files = await withContext(ctx, (ctx) => typeSchema.render.call(ctx, node, ctx))
```
