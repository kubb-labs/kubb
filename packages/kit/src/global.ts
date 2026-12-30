import type { FileNode } from '@kubb/ast'

declare global {
  namespace Kubb {
    /**
     * Resolvers a plugin can offer in `provides` under a name, such as `types: ResolverTs`, for `ctx.from(name)` to read.
     */
    interface ProvideRegistry {}
    interface MemoRegistry {
      /** File base names by extension and then name, set by `resolverCasedFile`. */
      'kubb:fileBaseNames': Map<string, Map<string, FileNode['baseName']>>
    }
  }
}
