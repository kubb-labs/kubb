import { memo } from '@internals/utils'
import type { FileNode } from '@kubb/ast'
import { defineResolver, toFilePath } from '@kubb/core'

/**
 * A `file.baseName` rule that nests dotted names and cases the file name with `caseLast`.
 *
 * @example
 * ```ts
 * // Writes the schema `pet.petId` to `pet/PetId.ts`.
 * const resolver = createResolver({ pluginName: 'plugin-example', ...resolverCasedFile(casing.pascal) })
 * ```
 */
export function resolverCasedFile(caseLast: (part: string) => string): {
  file: { baseName(options: { name: string; extname: FileNode['extname'] }): FileNode['baseName'] }
} {
  return defineResolver({
    file: {
      baseName({ name, extname }: { name: string; extname: FileNode['extname'] }): FileNode['baseName'] {
        // Keyed by the extension and then the bare name, so a cached lookup builds and hashes no key string.
        const byName = memo(
          this.memo('kubb:fileBaseNames', () => new Map<string, Map<string, FileNode['baseName']>>()),
          extname,
          () => new Map<string, FileNode['baseName']>(),
        )

        return memo(byName, name, (): FileNode['baseName'] => `${toFilePath(name, caseLast)}${extname}`)
      },
    },
  })
}
