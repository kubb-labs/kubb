import type { UserConfig } from 'tsdown'

export type Options = Partial<Record<'entry' | 'dtsEntry', UserConfig['entry']>> & Pick<UserConfig, 'deps'>

/**
 * The builds every package has: the ESM JavaScript, then its declarations.
 * `dtsEntry` narrows `entry` to the entries that get declarations.
 * `deps` replaces the default, which keeps `@kubb/*` external and bundles `@internals/*`.
 * A package under `dependencies` stays external, and one under `devDependencies` is bundled, so a
 * pure JavaScript library belongs in `devDependencies`. A library with a native binary or files it
 * reads from its own folder, such as `yuku`, `jiti`, or `unplugin`, belongs in `dependencies`.
 * The JavaScript is minified and ships with source maps. `keepNames` keeps function and class
 * names, so a stack trace names its frames, and `node --enable-source-maps` gives the source lines.
 * Declarations get their own build, since `keepNames` leaks an untyped `__name` helper into .d.ts files.
 */
export function packageBuilds({
  entry = { index: 'src/index.ts' },
  dtsEntry = entry,
  deps = { neverBundle: [/^@kubb\//], alwaysBundle: [/@internals/], onlyBundle: false },
}: Options = {}): Array<UserConfig> {
  const shared: Partial<UserConfig> = { format: 'esm', platform: 'node', sourcemap: true, shims: true, deps, fixedExtension: false }

  return [
    { entry, dts: false, ...shared, minify: true, outputOptions: { keepNames: true } },
    { entry: dtsEntry, ...shared, dts: { dtsOnly: true, tsconfig: '../../tsconfig.dts.json' } },
  ]
}
