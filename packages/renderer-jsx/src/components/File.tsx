import type { ast } from '@kubb/ast'
import type { Key, KubbReactElement, KubbReactNode } from '../kubb-react-element.ts'

export type BasePropsWithBaseName = Pick<ast.FileNode, 'baseName' | 'path'>

export type BasePropsWithoutBaseName = {
  baseName?: never
  /**
   * Fully qualified path to the generated file.
   * Optional when `baseName` is omitted, the component renders its children inline.
   */
  path?: string | null
}

export type BaseProps = BasePropsWithBaseName | BasePropsWithoutBaseName

export type FileProps<TMeta extends object> = BaseProps &
  Pick<ast.UserFileNode<TMeta>, 'banner' | 'footer' | 'copy' | 'inline'> & {
    key?: Key
    /**
     * Arbitrary metadata attached to the file node for plugins to read.
     */
    meta?: TMeta | null | undefined
    /**
     * Child nodes rendered as the content of this file (source blocks, imports, exports).
     */
    children?: KubbReactNode
  }

/**
 * Declares a generated file entry for Kubb to write.
 *
 * When both `baseName` and `path` are provided, the component registers a new
 * `FileNode` and passes its children through as source blocks.
 * When either is omitted the children are rendered inline without creating a file entry.
 *
 * @example Basic file with a source block
 * ```tsx
 * <File baseName="petStore.ts" path="src/models/petStore.ts">
 *   <Code name="petSchema" export>
 *     {`export const petSchema = z.object({ id: z.number() })`}
 *   </Code>
 * </File>
 * ```
 */
export function File<TMeta extends object = object>({ children, ...props }: FileProps<TMeta>): KubbReactElement {
  if (!props.baseName || !props.path) {
    return <>{children}</>
  }

  return <kubb-file {...props}>{children}</kubb-file>
}

type FileExportProps = ast.ExportInput & { key?: Key }

function FileExport(props: FileExportProps): KubbReactElement {
  return <kubb-export {...props} />
}

type FileImportProps = ast.ImportInput & { key?: Key }

function FileImport(props: FileImportProps): KubbReactElement {
  return <kubb-import {...props} />
}

export declare namespace File {
  /**
   * Declares an export entry for the enclosing {@link File}.
   *
   * The export is emitted at the top of the generated file. A name without a
   * `space` is a value.
   *
   * @example Named export
   * ```tsx
   * <File.Export names={[{ name: 'Pet' }]} path="./models/petStore" />
   * // export { Pet } from './models/petStore'
   * ```
   *
   * @example Type-only wildcard export
   * ```tsx
   * <File.Export names={[{ name: '*', space: 'type' }]} path="./models/petStore" />
   * // export type * from './models/petStore'
   * ```
   */
  export let Export: (props: FileExportProps) => KubbReactElement

  /**
   * Declares an import entry for the enclosing {@link File}.
   *
   * The import is emitted at the top of the generated file. A name without a
   * `space` is a value.
   *
   * @example Named import
   * ```tsx
   * <File.Import names={[{ name: 'useState', space: 'value' }]} path="react" />
   * // import { useState } from 'react'
   * ```
   *
   * @example Namespace import
   * ```tsx
   * <File.Import names={[{ name: '*', alias: 'z', space: 'value' }]} path="zod" />
   * // import * as z from 'zod'
   * ```
   */
  export let Import: (props: FileImportProps) => KubbReactElement
}

File.Export = FileExport
File.Import = FileImport
