import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

type Plugin = Extract<NonNullable<ReturnType<typeof packageBuild>['plugins']>, { name: string }>

/**
 * The loaders `unplugin` hands to webpack and rspack by file path, next to its own file.
 * With `unplugin` bundled, that folder is `dist`, so each loader is built there as an entry.
 */
const LOADERS = ['webpack/loaders/load', 'webpack/loaders/transform', 'rspack/loaders/load', 'rspack/loaders/transform'] as const

/**
 * `unplugin` asks for each loader as an `.mjs` file. The build writes `.js`, so this adds the `.mjs` file that re-exports it.
 * The build fails when the bundled code asks for a file next to it that the build does not write,
 * which is what a new `unplugin` version with another loader would cause.
 */
const loaderFiles: Plugin = {
  name: 'kubb:unplugin-loader-files',
  generateBundle(_options, bundle) {
    for (const loader of LOADERS) {
      const name = loader.slice(loader.lastIndexOf('/') + 1)
      this.emitFile({ type: 'asset', fileName: `${loader}.mjs`, source: `export * from './${name}.js'\nexport { default } from './${name}.js'\n` })
    }

    const written = new Set(LOADERS.map((loader) => `${loader}.mjs`))
    const code = Object.values(bundle)
      .map((chunk) => (chunk.type === 'chunk' ? chunk.code : ''))
      .join('\n')
    const missing = [...code.matchAll(/import\.meta\.dirname,\s*[`'"]([^`'"]+)[`'"]/g)]
      .map((match) => match[1] ?? '')
      .find((fileName) => !written.has(fileName))
    if (missing !== undefined) this.error(`The bundled code loads "${missing}" from its folder, and the build does not write that file.`)
  },
}

const build = packageBuild({
  entry: ['src/*.ts', '!src/*.test.ts', Object.fromEntries(LOADERS.map((loader) => [loader, `unplugin/${loader}`]))],
  // `webpack-virtual-modules` stays a dependency: `unplugin` loads it with `require` at run time.
  // The bundlers are optional peers. `unplugin` imports their types, which must stay imports.
  external: ['webpack-virtual-modules', /^(?:@farmfe\/core|@rsbuild\/core|@rspack\/core|bun|esbuild|rolldown|rollup|unloader|vite|webpack)(?:\/|$)/],
  bundled: [
    'unplugin',
    '@jridgewell/remapping',
    '@jridgewell/sourcemap-codec',
    '@jridgewell/trace-mapping',
    '@jridgewell/resolve-uri',
    '@jridgewell/gen-mapping',
    '@rolldown/pluginutils',
    'picomatch',
  ],
})

export default defineConfig({ ...build, plugins: [build.plugins, loaderFiles] })
