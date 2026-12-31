import type { CoreDiagnosticCodes } from './diagnostics/diagnostic-catalog.ts'
import type { RunEventNames } from './generate/events.ts'

declare global {
  namespace Kubb {
    /**
     * Registry that maps plugin names to their `PluginType`.
     * Augment this interface in each plugin's `types.ts` to enable automatic
     * typing for `getPlugin` and `requirePlugin`.
     *
     * @example
     * ```ts
     * // packages/plugin-ts/src/types.ts
     * declare global {
     *   namespace Kubb {
     *     interface PluginRegistry {
     *       'plugin-ts': PluginTs
     *     }
     *   }
     * }
     * ```
     */
    interface PluginRegistry {}

    /**
     * Resolvers a plugin can offer in `provides` under a name, such as `types: ResolverTs`, for `ctx.from(name)` to read.
     */
    interface ProvideRegistry {}

    /**
     * Registry of memo key prefixes to the value stored under them, so `memo(`prefix:rest`, compute)`
     * returns that type. Augment it the way `PluginRegistry` is augmented.
     */
    interface MemoRegistry {
      name: string
      resolveName: string
    }

    /**
     * Registry of the names in `Diagnostics.code` and their codes, which a `Diagnostics.Error` accepts. Another package
     * augments it with its own codes, and passes their texts to `Diagnostics.register`.
     *
     * @example
     * ```ts
     * // packages/studio/src/global.ts
     * declare global {
     *   namespace Kubb {
     *     interface DiagnosticRegistry {
     *       studioRefused: 'KUBB_STUDIO_REFUSED'
     *     }
     *   }
     * }
     * ```
     */
    interface DiagnosticRegistry extends CoreDiagnosticCodes {}

    /**
     * Registry of the names in `eventName`. Another package augments it with the events it sends, and passes them to
     * `registerEventNames`.
     *
     * @example
     * ```ts
     * // packages/studio/src/global.ts
     * declare global {
     *   namespace Kubb {
     *     interface EventNameRegistry {
     *       studioConnected: 'studio:connected'
     *     }
     *   }
     * }
     * ```
     */
    interface EventNameRegistry extends RunEventNames {}
  }
}
