import { addRspackPlugin, addWebpackPlugin, defineNuxtModule } from '@nuxt/kit'
import '@nuxt/schema'
import { generateOnce, unpluginImport, type UnpluginKubbOptions } from 'unplugin-kubb'

export type ModuleOptions = UnpluginKubbOptions

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-unplugin-kubb',
    configKey: 'unpluginKubb',
  },
  setup(moduleOptions, nuxt) {
    // `nuxt dev ./app` runs outside the app's folder, so look for `kubb.config.*` from the app.
    const options = { cwd: nuxt.options.rootDir, ...moduleOptions }

    // Generate once before the builds start, in `nuxt build` and `nuxt dev`. Nuxt runs its client,
    // server, and Nitro builds in an order that differs per version, and all of them read the files.
    nuxt.hook('build:before', () => generateOnce(options))

    // Every build loads an imported spec. `addVitePlugin` leaves out the Nitro environment that
    // Nuxt 5 adds to Vite, so the plugin goes into the config all environments share.
    nuxt.hook('vite:extend', ({ config }) => {
      config.plugins = [...(config.plugins ?? []), unpluginImport.vite(options)]
    })
    addWebpackPlugin(() => unpluginImport.webpack(options))
    addRspackPlugin(() => unpluginImport.rspack(options))

    // Nitro 2, in Nuxt 3 and 4, bundles `server/` with Rollup and not with the app's builder.
    nuxt.hook('nitro:config', (config) => {
      config.rollupConfig = { ...config.rollupConfig, plugins: [unpluginImport.rollup(options), config.rollupConfig?.plugins] }
    })
  },
})
