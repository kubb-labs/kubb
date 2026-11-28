/**
 * Whether `ctx` is a plugin setup context, the only hook context with `setOptions`. Structural, so it narrows a
 * context union such as `KubbContext` to its setup member without importing `@kubb/core`.
 *
 * @example
 * `if (isSetupContext(ctx)) ctx.setOptions(options)`
 */
export function isSetupContext<TContext extends object>(ctx: TContext): ctx is Extract<TContext, { setOptions: unknown }> {
  return 'setOptions' in ctx
}
