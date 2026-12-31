import type { KubbReactElement, KubbReactNode } from '../kubb-react-element.ts'

export type OriginProps = {
  /**
   * The input location, in the form the adapter reads, such as `#/components/schemas/Pet`.
   */
  pointer?: string | undefined
  children?: KubbReactNode
}

/**
 * Sets the input location of every source inside it. An inner `Origin` wins.
 */
export function Origin({ pointer, children }: OriginProps): KubbReactElement {
  return <kubb-origin pointer={pointer}>{children}</kubb-origin>
}
