import type { ast } from '@kubb/ast'
import { renderJsx } from './renderJsx.ts'
import type { JsxRenderer, KubbReactElement } from './types.ts'

/**
 * Collects the files of each `render` call into `files`.
 *
 * @deprecated Use `renderJsx(element)`, which returns the files. Removed in Kubb v6.
 */
export function jsxRenderer(): JsxRenderer {
  const files: Array<ast.FileNode> = []

  return {
    async render(element: KubbReactElement): Promise<void> {
      files.push(...renderJsx(element))
    },
    files,
    [Symbol.dispose]() {},
  }
}
