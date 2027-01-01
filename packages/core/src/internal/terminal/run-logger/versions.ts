import { readInstalledPackages } from '../../../manifest/installed-packages.ts'
import { BUNDLED_PACKAGES } from '../../config/kubb-package.ts'
import type { Versions } from '../../generation/generation-result.ts'

/**
 * `version`, the running Kubb's own, and each installed extension package of the project at `root`: its dependencies that ship a
 * `kubb-extension.json`, plus the extensions bundled with `kubb`. Kubb Studio reports the same list for a run.
 *
 * @example
 * `const versions = await readVersions({ root: config.root, version })`
 */
export async function readVersions({ root, version }: { root: string; version: string }): Promise<Versions> {
  const installed = await readInstalledPackages({ root, packages: BUNDLED_PACKAGES, resolveFrom: ['kubb'] })
  const packages = installed
    .flatMap(({ package: name, version: installedVersion, manifest }) =>
      installedVersion !== undefined && manifest ? [[name, installedVersion] as const] : [],
    )
    .toSorted(([a], [b]) => a.localeCompare(b))
  return { kubb: version, packages: Object.fromEntries(packages) }
}
