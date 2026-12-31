import type { KubbReactElement, KubbReactNode, Key } from './kubb-react-element.ts'

import type { ast } from '@kubb/ast'

/**
 * JSX contract for `@kubb/renderer-jsx`, resolved through `jsxImportSource`.
 *
 * It is self-contained and does not extend `React.JSX`. It only has
 * the custom `kubb-*` hosts plus `br`, and supports pure function components, so
 * the HTML element and class-component machinery from `@types/react` is not needed.
 */
export namespace JSX {
  type ElementType = string | ((props: never) => KubbReactNode)
  type Element = KubbReactElement

  interface ElementChildrenAttribute {
    children: {}
  }

  interface IntrinsicAttributes {
    key?: Key | null | undefined
  }

  interface IntrinsicElements {
    ['kubb-jsx']: {
      children?: string | undefined
    }
    ['kubb-file']: Omit<ast.UserFileNode, 'sources' | 'imports' | 'exports' | 'meta' | 'pointer'> & {
      meta?: ast.FileNode['meta'] | null | undefined
      id?: string | null | undefined
      children?: KubbReactNode
    }
    ['kubb-origin']: Pick<ast.SourceNode, 'pointer'> & {
      children?: KubbReactNode
    }
    ['kubb-code']: Pick<ast.SourceNode, 'name' | 'export' | 'default' | 'space'> & {
      children?: KubbReactNode
    }
    ['kubb-raw']: Pick<ast.SourceNode, 'name'> & {
      children?: KubbReactNode
    }
    ['kubb-import']: ast.ImportInput & {}
    ['kubb-export']: ast.ExportInput & {}
    ['kubb-function']: Omit<ast.FunctionNode, 'kind'> & {
      children?: KubbReactNode
    }
    ['kubb-arrow-function']: Omit<ast.ArrowFunctionNode, 'kind'> & {
      children?: KubbReactNode
    }
    ['kubb-const']: Omit<ast.ConstNode, 'kind'> & {
      children?: KubbReactNode
    }
    ['kubb-type']: Omit<ast.TypeNode, 'kind'> & {
      children?: KubbReactNode
    }
    br: {}
  }
}
