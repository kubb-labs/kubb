import type { UserConfig } from 'tsdown'
import { slimSourceMaps } from './slim-source-maps.ts'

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
 * The build every package has: the ESM JavaScript with its declarations.
 * `@kubb/*` stays external and `@internals/*` is bundled.
 * A package under `dependencies` stays external, and one under `devDependencies` is bundled, so a
 * pure JavaScript library belongs in `devDependencies` and in `bundled`. A library with files it
 * reads from its own folder, such as `jiti`, belongs in `dependencies`.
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
