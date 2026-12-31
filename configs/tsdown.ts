import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UserConfig } from 'tsdown'

type Plugin = Extract<NonNullable<UserConfig['plugins']>, { name: string }>

export type Options = Partial<Record<'entry' | 'dtsEntry', UserConfig['entry']>> & {
  /**
   * The libraries from `node_modules` that end up in the bundle, with the ones they import.
   * The build fails on a library that is bundled and not listed here.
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

type SourceMap = { sources: Array<string>; sourcesContent?: Array<string | null> }

/**
 * Drops the source text of bundled libraries from the source maps. The maps still point at the
 * library files, and Kubb's own source stays in full.
 */
const sourceMapWithoutLibrarySources: Plugin = {
  name: 'kubb:source-map-without-library-sources',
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
          if (!map?.sourcesContent) return

          map.sourcesContent = map.sourcesContent.map((content, index) => (map.sources[index]?.includes('node_modules') ? null : content))
          await writeFile(file, JSON.stringify(map))
        }),
    )
  },
}

/**
 * The builds every package has: the ESM JavaScript, then its declarations.
 * `dtsEntry` narrows `entry` to the entries that get declarations.
 * `@kubb/*` stays external and `@internals/*` is bundled.
 * A package under `dependencies` stays external, and one under `devDependencies` is bundled, so a
 * pure JavaScript library belongs in `devDependencies` and in `bundled`. A library with a native
 * binary or files it reads from its own folder, such as `yuku`, `jiti`, or `unplugin`, belongs in
 * `dependencies`.
 * The JavaScript is minified and ships with source maps. `keepNames` keeps function and class
 * names, so a stack trace names its frames, and `node --enable-source-maps` gives the source lines.
 * Declarations get their own build, since `keepNames` leaks an untyped `__name` helper into .d.ts files.
 */
export function packageBuilds({
  entry = { index: 'src/index.ts' },
  dtsEntry = entry,
  bundled = [],
  external = [],
  alias = {},
}: Options = {}): Array<UserConfig> {
  const shared: Partial<UserConfig> = {
    format: 'esm',
    platform: 'node',
    sourcemap: true,
    fixedExtension: false,
    alias,
  }

  const deps = { neverBundle: [/^@kubb\//, ...external], alwaysBundle: [/@internals/] }

  return [
    {
      entry,
      dts: false,
      ...shared,
      deps: { ...deps, onlyBundle: bundled },
      minify: true,
      publint: 'ci-only',
      outputOptions: { keepNames: true },
      plugins: [sourceMapWithoutLibrarySources],
    },
    // Declarations inline types from other libraries than the JavaScript does, so the list does not apply.
    { entry: dtsEntry, ...shared, deps: { ...deps, onlyBundle: false }, dts: { dtsOnly: true, tsconfig: '../../tsconfig.dts.json' } },
  ]
}
