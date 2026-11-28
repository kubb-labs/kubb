import type { Key, KubbReactElement } from '../../types.ts'

export type ParagraphProps = {
  key?: Key
  /**
   * Paragraph text. Inline markdown (links, emphasis, code spans) is passed
   * through verbatim.
   */
  children: string
}

/**
 * Renders a markdown paragraph.
 *
 * Emits a raw source block (like `<Raw>`) containing the text as-is. Paragraphs are
 * separated from surrounding blocks by blank lines via the parser's source
 * joining.
 *
 * @example
 * ```tsx
 * <Paragraph>{'A pet object with `id` and `name` fields.'}</Paragraph>
 * ```
 */
export function Paragraph({ children }: ParagraphProps): KubbReactElement {
  return <kubb-raw>{children}</kubb-raw>
}
