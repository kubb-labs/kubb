import { Diagnostics } from '@kubb/core'
import type { BuildModule } from '@kubb/studio'

/**
 * Loads the `@kubb/build` the image installs next to the runner, for a build Studio asks for. Throws a missing
 * dependency error on an image without it, which Studio shows as the reason the build failed.
 */
export async function loadBuild(load: (specifier: string) => Promise<unknown> = (specifier) => import(specifier)): Promise<BuildModule> {
  // A variable specifier keeps the bundler from inlining the package, so the image's own install is used.
  const specifier = '@kubb/build'
  const loaded = (await load(specifier).catch(() => undefined)) as Partial<BuildModule> | undefined
  if (typeof loaded?.createBuild !== 'function') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: 'Missing dependency: @kubb/build. This runner image cannot publish builds.',
      help: 'Update the Kubb runner image.',
    })
  }

  return { createBuild: loaded.createBuild }
}
