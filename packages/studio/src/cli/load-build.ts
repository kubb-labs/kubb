import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readPointer } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import { version as studioVersion } from '../../package.json'
import type { BuildModule } from '../generation/run-build.ts'

const PACKAGE_NAME = '@kubb/build'

/**
 * The ESM entry of the `@kubb/build` in the `node_modules` of `from` or a folder above it, like Node resolves a package,
 * or `undefined` when there is none. `NODE_PATH` and global folders are not searched.
 */
async function resolveFrom(from: string): Promise<string | undefined> {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const packageDir = path.join(dir, 'node_modules', ...PACKAGE_NAME.split('/'))
    const manifestPath = path.join(packageDir, 'package.json')
    if (existsSync(manifestPath)) {
      const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
      const entry = [readPointer(manifest, '#/exports/./import/default'), readPointer(manifest, '#/module')].find((value) => typeof value === 'string')

      return path.join(packageDir, entry ?? 'dist/index.js')
    }

    if (path.dirname(dir) === dir) return undefined
  }
}

export type LoadBuildOptions = {
  /** Folders to look for an installed `@kubb/build` from, in order, such as the project's. */
  roots: Array<string>
  /**
   * A folder to look in after `roots`, such as one a CI action installed `@kubb/build` into.
   * @default process.env.KUBB_BUILD_PATH
   */
  extraRoot?: string
  /** The folder of `@kubb/studio`, which finds a `@kubb/build` installed next to it, such as by `npx --package`. */
  studioRoot?: string
  /** The `@kubb/build` version the missing-dependency hint names: the one of `@kubb/studio`. */
  version?: string
}

/**
 * Loads the `@kubb/build` the project installs, then the one in `KUBB_BUILD_PATH`, then the one next to `@kubb/studio`. A project
 * that publishes builds installs it, and the error says how when it is missing.
 */
export async function loadBuild({
  roots,
  extraRoot = process.env.KUBB_BUILD_PATH || undefined,
  studioRoot = path.dirname(fileURLToPath(import.meta.url)),
  version = studioVersion,
}: LoadBuildOptions): Promise<BuildModule> {
  for (const from of [...roots, ...(extraRoot ? [extraRoot] : []), studioRoot]) {
    const entry = await resolveFrom(from)
    if (entry) return import(pathToFileURL(entry).href) as Promise<BuildModule>
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.missingDependency,
    severity: 'error',
    message: `Missing dependency: ${PACKAGE_NAME}. \`kubb studio build\` needs it to pack and publish a build.`,
    help: `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`,
  })
}
