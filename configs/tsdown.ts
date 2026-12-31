import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UserConfig } from 'tsdown'
import { type SourceMap, withoutLibraryMappings } from './without-library-mappings.ts'

type Plugin = Extract<NonNullable<UserConfig['plugins']>, { name: string }>

export type Options = {
  entry?: UserConfig['entry']
  /**
   * The libraries from `node_modules` that end up in the JavaScript or the declarations, with the
   * ones they import. The build fails on a library that is bundled and not listed here.
   */
  bundled?: Array<string>
  /**
   * Imports that stay external next to `@kubb/*` and the package's `dependencies`.
   */
  external?: Array<string | RegExp>
  /**
   * Imports to swap for another file, such as a stub for library code the package never reaches.
   */
  alias?: Record<string, string>
}

/**
 * Shrinks the source maps to what a Kubb stack trace needs. The embedded source text goes, which is more
 * than half of their size, and so do the mappings into bundled libraries. The mappings of Kubb's own code
 * stay, so a stack trace still resolves to its file and line.
 */
const slimSourceMaps: Plugin = {
  name: 'kubb:slim-source-maps',
  async writeBundle(options, bundle) {
    const dir = options.dir
    if (!dir) return

    await Promise.all(
      Object.keys(bundle)
        .filter((fileName) => fileName.endsWith('.js'))
        .map(async (fileName) => {
          const file = join(dir, `${fileName}.map`)
          const map = await readFile(file, 'utf8').then(
            (text) => JSON.parse(text) as SourceMap,
            () => undefined,
          )
          if (!map) return

          await writeFile(file, JSON.stringify({ ...withoutLibraryMappings(map), sourcesContent: undefined }))
        }),
    )
  },
}

/**
 * The build every package has: the ESM JavaScript with its declarations.
 * `@kubb/*` stays external and `@internals/*` is bundled.
 * A package under `dependencies` stays external, and one under `devDependencies` is bundled, so a
 * pure JavaScript library belongs in `devDependencies` and in `bundled`. A library with files it
 * reads from its own folder, such as `unplugin`, belongs in `dependencies`.
 * The JavaScript is minified and ships with source maps. `keepNames` keeps function and class
 * names, so a stack trace names its frames, and `node --enable-source-maps` gives the source lines.
 */
export function packageBuild({ entry = { index: 'src/index.ts' }, bundled = [], external = [], alias = {} }: Options = {}): UserConfig {
  return {
    entry,
    format: 'esm',
    platform: 'node',
    sourcemap: true,
    fixedExtension: false,
    alias,
    dts: { tsconfig: '../../tsconfig.dts.json' },
    deps: { neverBundle: [/^@kubb\//, ...external], alwaysBundle: [/@internals/], onlyBundle: bundled },
    minify: true,
    publint: 'ci-only',
    outputOptions: { keepNames: true },
    plugins: [slimSourceMaps],
  }
}
