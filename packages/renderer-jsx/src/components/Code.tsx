import type { ast } from '@kubb/ast'
import type { Key, KubbReactElement, KubbReactNode } from '../kubb-react-element.ts'

export type CodeProps = {
  key?: Key | undefined
  name: string
  /**
   * Lists the declaration in barrels. The text still needs its own `export` keyword.
   */
  export?: boolean | undefined
  /**
   * Marks an exported declaration as the default export, which barrels skip.
   */
  default?: boolean | undefined
  /**
   * Whether the declaration is a type or a value. Imports and barrels of a type print `type`.
   * @default 'value'
   */
  space?: ast.Space | undefined
  children?: KubbReactNode
}

/**
 * A printed declaration in a `File`, in any language. For a declaration written in JSX, or a TypeScript type, use `Const`, `Type` or `Function`.
 */
export function Code({ children, name, export: canExport, default: isDefault, space }: CodeProps): KubbReactElement {
  return (
    <kubb-code name={name} export={!!canExport} default={isDefault} space={space}>
      {children}
    </kubb-code>
  )
}
