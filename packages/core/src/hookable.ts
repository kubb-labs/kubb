import { memo, toError } from '@internals/utils'

/**
 * A function that can be registered as a hook listener, synchronous or async. Any return value is
 * allowed and ignored, so handlers that return a result for their own callers still register.
 */
export type AsyncListener<TArgs extends Array<unknown>> = (...args: TArgs) => unknown

/**
 * Typed hook emitter that awaits all async listeners before resolving.
 *
 * @example
 * ```ts
 * const hooks = new Hookable<{ build: [name: string] }>()
 * hooks.hook('build', async (name) => { console.log(name) })
 * await hooks.callHook('build', 'petstore') // all listeners awaited
 * ```
 */
export class Hookable<THooks extends { [K in keyof THooks]: Array<unknown> }> {
  readonly #listeners = memo.create<string, Set<AsyncListener<Array<unknown>>>>()

  /**
   * Calls `hookName` and awaits all registered listeners sequentially.
   * Throws if any listener rejects, wrapping the cause in an error that names the hook.
   *
   * @example
   * ```ts
   * await hooks.callHook('build', 'petstore')
   * ```
   */
  callHook<THookName extends keyof THooks & string>(hookName: THookName, ...hookArgs: THooks[THookName]): Promise<void> | void {
    const listeners = this.#listeners.get(hookName)
    if (!listeners?.size) return

    return this.#emitAll(hookName, [...listeners], hookArgs)
  }

  async #emitAll(hookName: string, listeners: Array<AsyncListener<Array<unknown>>>, hookArgs: Array<unknown>): Promise<void> {
    for (const listener of listeners) {
      try {
        await listener(...hookArgs)
      } catch (err) {
        // Only the hook name goes in the message: the args can be a whole `Config` or AST subtree.
        throw new Error(`Error in async listener for "${hookName}"`, { cause: toError(err) })
      }
    }
  }

  /**
   * Registers a persistent listener for `hookName` and returns a function that removes it.
   *
   * @example
   * ```ts
   * const unhook = hooks.hook('build', async (name) => { console.log(name) })
   * unhook() // removes it
   * ```
   */
  hook<THookName extends keyof THooks & string>(hookName: THookName, handler: AsyncListener<THooks[THookName]>): () => void {
    const listeners = memo(this.#listeners, hookName, () => new Set())
    const listener = handler as AsyncListener<Array<unknown>>
    listeners.add(listener)

    return () => void listeners.delete(listener)
  }
}
