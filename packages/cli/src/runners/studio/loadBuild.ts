import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Diagnostics } from '@kubb/core'
import { version as cliVersion } from '../../../package.json'

/** What the CLI uses from `@kubb/build`. */
export type BuildModule = Pick<typeof import('@kubb/build'), 'createBuild'>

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
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { module?: string; exports?: { '.'?: { import?: { default?: string } } } }

      return path.join(packageDir, manifest.exports?.['.']?.import?.default ?? manifest.module ?? 'dist/index.js')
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
  /** The CLI's own folder, which finds a `@kubb/build` installed next to it, such as by `npx --package`. */
  cliRoot?: string
  /** The `@kubb/build` version the missing-dependency hint names: the CLI's own. */
  version?: string
}

/**
 * Loads the `@kubb/build` the project installs, then the one in `KUBB_BUILD_PATH`, then the one next to the CLI. It is an
 * optional peer of the CLI, so a project that publishes builds installs it, and the error says how when it is missing.
 */
export async function loadBuild({
  roots,
  extraRoot = process.env.KUBB_BUILD_PATH || undefined,
  cliRoot = path.dirname(fileURLToPath(import.meta.url)),
  version = cliVersion,
}: LoadBuildOptions): Promise<BuildModule> {
  for (const from of [...roots, ...(extraRoot ? [extraRoot] : []), cliRoot]) {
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
