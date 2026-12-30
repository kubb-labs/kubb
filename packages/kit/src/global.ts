import type { FileNode } from '@kubb/ast'

declare global {
  namespace Kubb {
    interface MemoRegistry {
      /** File base names by extension and then name, set by `resolverCasedFile`. */
      'kubb:fileBaseNames': Map<string, Map<string, FileNode['baseName']>>
    }
  }
}
