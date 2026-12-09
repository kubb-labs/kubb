import { isDeepStrictEqual } from 'node:util'
import type { ExtensionManifest } from '@kubb/core'

/**
 * Whether `manifest` lists capability `name` in `provides`, under any option values.
 */
export function canProvide({ manifest, name }: { manifest: ExtensionManifest; name: string }): boolean {
  return (manifest.provides ?? []).some((capability) => capability.name === name)
}

/**
 * Whether `manifest` provides capability `name` with its default options, which is how `kubb init` and `kubb add`
 * write an extension. A `provides` entry counts when every `when` value equals the option's `default`.
 */
export function providesByDefault({ manifest, name }: { manifest: ExtensionManifest; name: string }): boolean {
  return (manifest.provides ?? []).some(
    (capability) =>
      capability.name === name &&
      Object.entries(capability.when ?? {}).every(([key, value]) => isDeepStrictEqual(manifest.options?.find((option) => option.key === key)?.default, value)),
  )
}
