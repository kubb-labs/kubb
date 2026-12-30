import type { CoreDiagnosticCodes } from './diagnosticCatalog.ts'
import type { RunEventNames } from './kubbEvents.ts'
import type { KubbFileProcessedContext, KubbPluginsDoneContext, KubbPluginsStartContext } from './types.ts'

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
     * Extension point for root `Config['output']` options.
     * Augment the `output` key in plugin packages to add extra fields
     * to the global output configuration without touching core types.
     *
     * @example
     * ```ts
     * // packages/plugin-barrel/src/global.ts
     * declare global {
     *   namespace Kubb {
     *     interface ConfigOptionsRegistry {
     *       output: {
     *         barrel?: BarrelConfig | false
     *       }
     *     }
     *   }
     * }
     * ```
     */
    interface ConfigOptionsRegistry {}

    /**
     * Extension point for per-plugin `Output` options.
     * Augment the `output` key in plugin packages to add extra fields
     * to the per-plugin output configuration without touching core types.
     *
     * @example
     * ```ts
     * // packages/plugin-barrel/src/global.ts
     * declare global {
     *   namespace Kubb {
     *     interface PluginOptionsRegistry {
     *       output: {
     *         barrel?: PluginBarrelConfig | false
     *       }
     *     }
     *   }
     * }
     * ```
     */
    interface PluginOptionsRegistry {}

    /**
     * Registry of memo key prefixes to the value stored under them, so `memo(`prefix:rest`, compute)`
     * returns that type. Augment it the way `PluginRegistry` is augmented.
     */
    interface MemoRegistry {
      name: string
      resolveName: string
      /**
       * The absolute `shared.path` and the shared schemas this build defines, set by the driver before setup.
       */
      'kubb:sharedSchemas': { path: string; schemas: Array<string>; written: Map<string, string> } | undefined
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

    /**
     * Registry of hook names to their listener argument tuples.
     * A host augments this interface to add its own hook events without touching core types.
     *
     * @example
     * ```ts
     * // packages/my-host/src/hooks.ts
     * declare global {
     *   namespace Kubb {
     *     interface KubbHooksRegistry {
     *       'my-host:connected': [ctx: { url: string }]
     *     }
     *   }
     * }
     * ```
     */
    interface KubbHooksRegistry {
      'kubb:plugins:start': [ctx: KubbPluginsStartContext]
      'kubb:plugins:done': [ctx: KubbPluginsDoneContext]
      'kubb:file:processed': [ctx: KubbFileProcessedContext]
    }
  }
}
