import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UserConfig } from 'tsdown'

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
 * Drops the embedded source text from the source maps, which is more than half of their size.
 * The maps keep their mappings, so a stack trace still resolves to its file and line.
 */
const sourceMapWithoutSources: Plugin = {
  name: 'kubb:source-map-without-sources',
  async writeBundle(options, bundle) {
    const dir = options.dir
    if (!dir) return

    await Promise.all(
      Object.keys(bundle)
        .filter((fileName) => fileName.endsWith('.js'))
        .map(async (fileName) => {
          const file = join(dir, `${fileName}.map`)
          const map: unknown = await readFile(file, 'utf8').then(
            (text) => JSON.parse(text),
            () => undefined,
          )
          if (typeof map !== 'object' || map === null || !('sourcesContent' in map) || !map.sourcesContent) return

          await writeFile(file, JSON.stringify({ ...map, sourcesContent: undefined }))
        }),
    )
  },
}

/**
 * The build every package has: the ESM JavaScript with its declarations.
 * `@kubb/*` stays external and `@internals/*` is bundled.
 * A package under `dependencies` stays external, and one under `devDependencies` is bundled, so a
 * pure JavaScript library belongs in `devDependencies` and in `bundled`. A library with a native
 * binary or files it reads from its own folder, such as `yuku`, `jiti`, or `unplugin`, belongs in
 * `dependencies`.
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
    plugins: [sourceMapWithoutSources],
  }
}
