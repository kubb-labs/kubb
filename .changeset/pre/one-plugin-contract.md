---
'@kubb/core': major
'@kubb/kit': major
'kubb': major
---

The plugin contract lives in `@kubb/core`. `defineExtension` from `@kubb/core` and from `kubb/kit` take the same `setup`, and core runs the templates.

- `@kubb/core` exports what `@kubb/kit` defined before: `Resolver`, `createResolver`, `defineResolver`, `toFilePath`, `PluginParts`, `Template`, `TemplateContext`, `TemplateKind`, `PrinterContext`, `PrinterFactory`, `ProvideName`, `FileOptions`, `FileTarget`, `From`, `FromResolver`, `RefName`, `ResolveOptionsContext`, and the resolver types. `kubb/kit` still exports them, so imports from `kubb/kit` keep working.
- `@kubb/core` also exports `TemplateNode`, `TemplateOf`, `TemplateResult`, `TemplateRenderer`, `ResolverOf`, `ResolverFor`, and `FinalizeContext`.
- `PluginType` from `@kubb/core` takes the resolver and the printer as its fourth and fifth type argument, like the one from `kubb/kit`.
- `setup` of a plugin defined with `@kubb/core` returns `PluginParts`: `options`, `resolver`, `macros`, `printer`, `templates`, `provides`, `files`, and `finalize`. The `visitor` part is removed. Use `templates`.
- `PluginSetupResult`, `PluginVisitor`, `PluginVisitNode`, and `PluginVisitContext` are removed from `@kubb/core`. Use `PluginParts`, `Template`, `TemplateNode['Schema'] | TemplateNode['Operation']`, and `TemplateContext`.
- `KitSetupContext` is removed. Use `KubbPluginSetupContext`.
- `KitVisitContext` is removed. Use `TemplateContext`, or `FinalizeContext` for the second argument of `finalize`.
- `setup` can return `files` alone. Before, it also needed `options`, `templates`, or `finalize`.
- `finalize` gets the full template context, with `resolver`, `options`, `from`, `file`, and `printer`. Its `options` are the plugin's options before the `override` rules.
- `PrinterContext` is the `TemplateContext` without `printer`, so a printer factory can also read `file`.
- A plugin definition takes `renderer`, which turns what a template returned into files. `defineExtension` from `kubb/kit` sets the JSX renderer. A plugin defined with `@kubb/core` alone returns `FileNode`s from its templates.
- `Kubb.ProvideRegistry` is declared by `@kubb/core`. Augment it as before.
- The `kubb:sharedSchemas` key of `Kubb.MemoRegistry` is removed. Kubb no longer keeps the shared schemas in `ctx.memo`.
