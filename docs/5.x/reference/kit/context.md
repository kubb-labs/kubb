---
layout: doc
title: Context - The ctx argument in every hook
description: 'Reference for the context Kubb passes to plugin code: what the ctx argument holds in each hook, the deprecated composables and their replacements, and withContext.'
outline:
  - 2
  - 3
order: 12
navigation:
  title: Context
  icon: i-iconoir-mirror
---

# Context

Kubb runs every plugin hook with one context object. `setup`, `kubb:plugin:setup`, the visit hooks, and template `render` get it as the `ctx` argument. Read config, options, and helpers from `ctx`, and pass `ctx` on to the functions a hook calls.

> [!WARNING]
> Reading the context from `this` is deprecated in `setup`, `kubb:plugin:setup`, the visit hooks, template `render`, generator methods, and macro callbacks. Use the `ctx` argument. Kubb v6 stops binding `this`. Printer handlers and resolver methods keep `this`.

## Where code runs {#where-code-runs}

| Code                                                                                             | Context                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `setup` and `kubb:plugin:setup`                                                                  | The [setup context](/docs/5.x/reference/kit/plugins#setup-context)        |
| `kubb:build:start`, `kubb:plugin:start`, `kubb:plugin:end`, `kubb:plugins:end`, `kubb:build:end` | The plugin's visit context, as `this`. The argument is the hook payload.  |
| [Visit hooks](/docs/5.x/reference/kit/hooks#visit-hooks)                                         | The plugin's visit context                                                |
| Events fired inside a hook with `ctx.hooks.callHook(...)`                                        | The context of the hook that fired them                                   |
| Template `render` and the `kubb:generate:*` events                                               | The [template context](/docs/5.x/reference/kit/templates#templatecontext) |
| The printer factory                                                                              | The printer context                                                       |
| [Printer handlers](/docs/5.x/reference/kit/ast#printer-handlers-and-context)                     | `this` and `ctx`: the printer context, with `transform` and `base`        |
| [Macro callbacks](/docs/5.x/reference/kit/ast#macro-options-and-callbacks)                       | `ctx`: the walk context, with the node's `parent`                         |

A plugin has one visit context per build, shared by its bus and visit hooks, so a value set in `kubb:build:start` is there in `kubb:plugin:visit:schema`.

- The visit context holds `config`, `plugin`, `memo`, `hooks`, `requirePlugin`, `upsertFile`, and the other visit hook members.
- The setup context adds `options`, `setOptions`, and `injectFile` to the members every context has. In a `kubb/kit` plugin it also holds the [kit setup methods](/docs/5.x/reference/kit/plugins#setup-context), such as `addTemplate` and `getResolver`, bound to that plugin.
- The template context adds `resolver`, `getResolver(name)`, per-node `options`, `printer`, `file`, and `from` to the visit context.

## Composables {#composables}

Composables are free functions that read the context of the running hook. Most are deprecated, and Kubb v6 removes them. Each deprecated one has a replacement on `ctx`:

| Deprecated                                                                  | Use instead                                                     |
| --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `useKubb()`, `tryUseKubb()`                                                 | The `ctx` argument                                              |
| `useConfig()`                                                               | `ctx.config`                                                    |
| `useOptions()`                                                              | `ctx.options`                                                   |
| `setOptions(options)`                                                       | `ctx.setOptions(options)`                                       |
| `injectFile(file)`                                                          | `ctx.injectFile(file)`                                          |
| `requirePlugin(name)`                                                       | `ctx.requirePlugin(name)`                                       |
| `addTemplate()`, `setResolver()`, `addMacro()`, `setPrinter()`, `provide()` | The same method on the setup `ctx`, such as `ctx.addTemplate()` |
| `addGenerator()`, `setMacros()`                                             | `ctx.addTemplate()`, `ctx.addMacro()`                           |
| `from(source)`                                                              | `ctx.from(source)` in a template                                |
| `file(node)`                                                                | `ctx.file(node)` in a template                                  |
| `useFileContext()`                                                          | The `ctx` argument of the template or printer factory           |
| `getResolver(name)`                                                         | `ctx.getResolver(name)`, or `getResolver(name, ctx.memo)`       |
| `ctx.memo(key, compute)`, `memo(key, compute)`                              | `ctx.memo.compute(key, compute)`, `memo.compute(key, compute)`  |

These stay supported:

- `getResolver(name, memo)` with a memo, which works outside a hook.
- The `memo` composable: `memo.compute`, `memo.get`, `memo.set`, and `memo.has` in any hook, and `memo(store, key, compute)` and `memo.create()` anywhere, caching in a store the caller owns.
- `withContext`, below.

Until v6, a deprecated composable works where its context exists. Outside that hook it throws [`KUBB_NO_CONTEXT`](/docs/5.x/reference/diagnostics#kubb-no-context).

A visit hook has no `ctx.getResolver`, so it passes its memo to `getResolver`:

```typescript [plugin.ts]
import { getResolver } from 'kubb/kit'

const hooks = {
  'kubb:plugin:visit:schema'(node, ctx) {
    const names = ctx.memo.compute('plugin-example:names', () => new Set<string>())
    if (node.name) names.add(getResolver('plugin-ts', ctx.memo).name(node.name))
  },
}
```

## `withContext` {#withcontext}

```typescript [Signature]
function withContext<TContext extends object, TResult>(ctx: TContext, fn: (this: TContext, ctx: TContext) => TResult): TResult
```

`withContext` runs `fn` with `ctx` as its argument, and sets it as the running context, also after an `await`. It returns what `fn` returns.

### In tests {#in-tests}

A plugin test can call a template or hook through `withContext` instead of `kubbContext.run`, so code that still reads a deprecated composable sees the test context:

```typescript [template.test.ts]
import { withContext } from 'kubb/kit'

const files = await withContext(ctx, (ctx) => typeSchema.render(node, ctx))
```
