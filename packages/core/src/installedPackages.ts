import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { exists } from '@internals/utils'
import { type ExtensionManifest, isExtensionManifest, isPackageName } from './manifest.ts'

export type InstalledPackage = { package: string; version?: string; manifest?: ExtensionManifest }

/** Reads and parses a JSON file. Throws when it is missing or not JSON. */
const readJSON = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'))

// Checked one at a time, so a near hit stops the search.
async function findPackageDir(dirs: Array<string>): Promise<string | undefined> {
  for (const dir of dirs) {
    if (await exists(path.join(dir, 'package.json'))) return dir
  }
  return undefined
}

export type ReadInstalledPackagesOptions = {
  root: string
  packages?: Iterable<string>
  resolveFrom?: Array<string>
}

/**
 * The `dependencies` and `devDependencies` of the project at `root`, plus `packages`, with the
 * installed version and the valid `kubb-extension.json` each one ships, when it does. A package
 * also counts as installed when it resolves from one of the `resolveFrom` packages, such as `kubb`
 * for the extensions it ships with.
 */
export async function readInstalledPackages(options: ReadInstalledPackagesOptions): Promise<Array<InstalledPackage>> {
  const installed = await readInstalledPackageDirs(options)
  return installed.map(({ dir: _dir, ...installedPackage }) => installedPackage)
}

/**
 * Like `readInstalledPackages`, plus the directory each installed package was found in.
 *
 * @internal
 */
export async function readInstalledPackageDirs({
  root,
  packages = [],
  resolveFrom = [],
}: ReadInstalledPackagesOptions): Promise<Array<InstalledPackage & { dir?: string }>> {
  const project = createRequire(path.resolve(root, 'package.json'))
  const requires = [
    project,
    ...resolveFrom.flatMap((name) => {
      try {
        return [createRequire(project.resolve(`${name}/package.json`))]
      } catch {
        return []
      }
    }),
  ]
  const packageJSON = (await readJSON(path.join(root, 'package.json')).catch(() => null)) as { dependencies?: unknown; devDependencies?: unknown } | null
  const dependencies = [packageJSON?.dependencies, packageJSON?.devDependencies].flatMap((record) =>
    typeof record === 'object' && record !== null ? Object.keys(record) : [],
  )

  return Promise.all(
    [...new Set([...dependencies, ...packages])].filter(isPackageName).map(async (name): Promise<InstalledPackage & { dir?: string }> => {
      // Found on disk rather than resolved, because an `exports` map may hide `package.json` and the manifest.
      const dir = await findPackageDir(requires.flatMap((require) => require.resolve.paths(name) ?? []).map((dir) => path.join(dir, name)))
      if (!dir) return { package: name }
      try {
        const { version } = (await readJSON(path.join(dir, 'package.json'))) as { version?: unknown }
        const manifest = await readJSON(path.join(dir, 'kubb-extension.json')).catch(() => undefined)
        return {
          package: name,
          version: typeof version === 'string' ? version : undefined,
          manifest: isExtensionManifest(manifest) ? manifest : undefined,
          dir,
        }
      } catch {
        return { package: name, dir }
      }
    }),
  )
}
