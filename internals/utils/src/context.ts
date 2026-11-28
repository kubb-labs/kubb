/**
 * Whether `ctx` is a plugin setup context, the only hook context with `setOptions`.
 */
export function isSetupContext<TContext extends object>(ctx: TContext): ctx is Extract<TContext, { setOptions: unknown }> {
  return 'setOptions' in ctx
}
