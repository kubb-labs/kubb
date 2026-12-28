import type { FileNode } from '@kubb/ast'

/**
 * Minimal interface any Kubb renderer must satisfy.
 *
 * `TElement` is the type the renderer accepts, for example `KubbReactElement`
 * for `@kubb/renderer-jsx` or a custom type for your own renderer. Defaults to
 * `unknown` so generators that don't care about the element type work without
 * specifying it.
 */
export type Renderer<TElement = unknown> = {
  /**
   * Renders `element` and populates {@link files} with the resulting {@link FileNode} objects.
   * Called once per render cycle. Must resolve before {@link files} is read.
   */
  render(element: TElement): Promise<void>
  /**
   * Accumulated {@link FileNode} results produced by the last {@link render} call.
   */
  readonly files: Array<FileNode>
  /**
   * Disposer hook so renderers participate in `using` blocks: `using r = rendererFactory()`
   * runs cleanup on every exit path, including thrown errors.
   */
  [Symbol.dispose](): void
}

/**
 * A factory function that produces a fresh {@link Renderer} per render cycle.
 *
 * Templates use this to declare which renderer handles their output.
 */
export type RendererFactory<TElement = unknown> = () => Renderer<TElement>

/**
 * Defines a renderer factory. Renderers turn a template's return value
 * (JSX, a template string, a tree of any shape) into `FileNode`s that get
 * written to disk.
 *
 * A renderer can target output formats beyond JSX, for instance a Handlebars
 * renderer or one that writes binary files. Kit renders JSX by itself. For another
 * format, a template calls the renderer in `render` and returns a copy of its `files`.
 *
 * @example A minimal renderer that wraps a custom runtime
 * ```ts
 * import { defineRenderer } from '@kubb/core'
 *
 * export const myRenderer = defineRenderer(() => {
 *   const runtime = new MyRuntime()
 *   return {
 *     async render(element) {
 *       await runtime.render(element)
 *     },
 *     get files() {
 *       return runtime.files
 *     },
 *     [Symbol.dispose]() {
 *       runtime.dispose()
 *     },
 *   }
 * })
 * ```
 */
export function defineRenderer<TElement = unknown>(factory: RendererFactory<TElement>): RendererFactory<TElement> {
  return factory
}

/** @deprecated Use `defineRenderer` from `@kubb/core`, or the factory itself. Removed in Kubb v6. */
export const createRenderer: typeof defineRenderer = defineRenderer
