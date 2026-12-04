import { readInstalledPackages, type Versions } from '@kubb/core'
import { BUNDLED_PACKAGES } from '@internals/shared'
import { version } from '../../package.json'

/**
 * The Kubb version and each installed extension package of the project at `root`: its dependencies that ship a
 * `kubb-extension.json`, plus the extensions bundled with `kubb`. Kubb Studio reports the same list for a run.
 *
 * @example
 * `const versions = await readVersions(config.root)`
 */
export async function readVersions(root: string): Promise<Versions> {
  const installed = await readInstalledPackages({ root, packages: BUNDLED_PACKAGES, resolveFrom: ['kubb'] })
  const packages = installed
    .flatMap(({ package: name, version, manifest }) => (version !== undefined && manifest ? [[name, version] as const] : []))
    .sort(([a], [b]) => a.localeCompare(b))
  return { kubb: version, packages: Object.fromEntries(packages) }
}
