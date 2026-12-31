import { addRspackPlugin, addWebpackPlugin, defineNuxtModule } from '@nuxt/kit'
import '@nuxt/schema'
import { createRollupPlugin, createRspackPlugin, createVitePlugin, createWebpackPlugin } from 'unplugin'

import { generateOnce, importUnpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

export type ModuleOptions = UnpluginKubbOptions

const viteImport = createVitePlugin(importUnpluginFactory)
const rollupImport = createRollupPlugin(importUnpluginFactory)
const webpackImport = createWebpackPlugin(importUnpluginFactory)
const rspackImport = createRspackPlugin(importUnpluginFactory)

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
      config.plugins = [...(config.plugins ?? []), viteImport(options)]
    })
    addWebpackPlugin(() => webpackImport(options))
    addRspackPlugin(() => rspackImport(options))

    // Nitro 2, in Nuxt 3 and 4, bundles `server/` with Rollup and not with the app's builder.
    nuxt.hook('nitro:config', (config) => {
      config.rollupConfig = { ...config.rollupConfig, plugins: [rollupImport(options), config.rollupConfig?.plugins] }
    })
  },
})
