import type { Macro } from '@kubb/ast'

/**
 * Types a macro for inference and a single construction site, mirroring `defineExtension`.
 * Adds no runtime behavior.
 *
 * @example
 * ```ts
 * const macroUntagged = defineMacro({
 *   name: 'untagged',
 *   operation(node) {
 *     return node.tags?.length ? undefined : { ...node, tags: ['untagged'] }
 *   },
 * })
 * ```
 */
export function defineMacro(macro: Macro): Macro {
  return macro
}
