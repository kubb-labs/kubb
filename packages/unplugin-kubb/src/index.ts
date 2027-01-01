import { createUnplugin } from 'unplugin'
import { importUnpluginFactory, unpluginFactory } from './unplugin/unplugin-factory.ts'

export { configFileCandidates, findConfigFile } from '@kubb/core/internal'
export { generateModule, selectConfig } from './unplugin/generate-module.ts'
export { loadConfigFile } from './unplugin/load-config-file.ts'
export { generateOnce, unpluginFactory } from './unplugin/unplugin-factory.ts'
export type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

/**
 * The plugin without the generation: it only loads imported specs. For a host that generates in its own hook, such as `kubb/nuxt`.
 */
export const unpluginImport = /* #__PURE__ */ createUnplugin(importUnpluginFactory)

const plugin = /* #__PURE__ */ createUnplugin(unpluginFactory)

export { plugin as unplugin, plugin as default }
