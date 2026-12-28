import type { FileNode } from '@kubb/ast'

/** @deprecated Return JSX or files from a template. Removed in Kubb v6. */
export type Renderer<TElement = unknown> = {
  render(element: TElement): Promise<void>
  readonly files: Array<FileNode>
  [Symbol.dispose](): void
}

/** @deprecated Return JSX or files from a template. Removed in Kubb v6. */
export type RendererFactory<TElement = unknown> = () => Renderer<TElement>

/** @deprecated Return JSX or files from a template. Removed in Kubb v6. */
export function defineRenderer<TElement = unknown>(factory: RendererFactory<TElement>): RendererFactory<TElement> {
  return factory
}

/** @deprecated Return JSX or files from a template. Removed in Kubb v6. */
export const createRenderer: typeof defineRenderer = defineRenderer
