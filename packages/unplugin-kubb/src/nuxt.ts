import { addRspackPlugin, addVitePlugin, addWebpackPlugin, defineNuxtModule } from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'

import rspack from './rspack.ts'
import type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'
import vite from './vite.ts'
import webpack from './webpack.ts'

export type ModuleOptions = UnpluginKubbOptions

const module: NuxtModule<ModuleOptions, ModuleOptions, false> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-unplugin-kubb',
    configKey: 'unpluginKubb',
  },
  defaults: undefined,
  setup(options, _nuxt) {
    // Nuxt builds the client before the server, so generating in the client build alone gives
    // the server build the files too. Skip the dev server, as the Vite integration does.
    const buildOptions = { dev: false, server: false }

    addVitePlugin(() => vite(options), buildOptions)
    addWebpackPlugin(() => webpack(options), buildOptions)
    addRspackPlugin(() => rspack(options), buildOptions)
  },
})

export default module
