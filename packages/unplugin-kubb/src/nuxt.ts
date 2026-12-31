import { addRspackPlugin, addVitePlugin, addWebpackPlugin, defineNuxtModule } from '@nuxt/kit'
import '@nuxt/schema'
import { createRspackPlugin, createVitePlugin, createWebpackPlugin } from 'unplugin'

import rspack from './rspack.ts'
import { importUnpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'
import vite from './vite.ts'
import webpack from './webpack.ts'

export type ModuleOptions = UnpluginKubbOptions

const viteImport = createVitePlugin(importUnpluginFactory)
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

    // Nuxt builds the client before the server, so generating in the client build alone gives
    // the server build the files too. Skip the dev server, as the Vite integration does.
    const generateOptions = { dev: false, server: false }

    addVitePlugin(() => vite(options), generateOptions)
    addWebpackPlugin(() => webpack(options), generateOptions)
    addRspackPlugin(() => rspack(options), generateOptions)

    // The Vue server build and the dev server do not generate, but both must still load an imported spec.
    // Nitro's own code, such as `server/api`, is not covered. Older `@nuxt/kit` misreads `build: false`,
    // so branch on Nuxt's own flag.
    const importOptions = nuxt.options.dev ? {} : { client: false }

    addVitePlugin(() => viteImport(options), importOptions)
    addWebpackPlugin(() => webpackImport(options), importOptions)
    addRspackPlugin(() => rspackImport(options), importOptions)
  },
})
