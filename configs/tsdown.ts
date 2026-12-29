import type { UserConfig } from 'tsdown'

export type Options = Partial<Record<'entry' | 'dtsEntry', UserConfig['entry']>> & Pick<UserConfig, 'deps'>

/**
 * The builds every package has: the ESM JavaScript, then its declarations.
 * `dtsEntry` narrows `entry` to the entries that get declarations.
 * `deps` replaces the default, which keeps `@kubb/*` external and bundles `@internals/*`.
 * Declarations get their own build, since `keepNames` leaks an untyped `__name` helper into .d.ts files.
 */
export function packageBuilds({
  entry = { index: 'src/index.ts' },
  dtsEntry = entry,
  deps = { neverBundle: [/^@kubb\//], alwaysBundle: [/@internals/] },
}: Options = {}): Array<UserConfig> {
  const shared: Partial<UserConfig> = { format: 'esm', platform: 'node', sourcemap: true, shims: true, deps, fixedExtension: false }

  return [
    { entry, dts: false, ...shared, outputOptions: { keepNames: true } },
    { entry: dtsEntry, ...shared, dts: { dtsOnly: true, tsconfig: '../../tsconfig.dts.json' } },
  ]
}
