import { createUnplugin } from 'unplugin'
import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export { configFileCandidates, findConfigFile } from '@kubb/core/internal'
export { generateModule, selectConfig } from './unplugin/generate-module.ts'
export { loadConfigFile } from './unplugin/load-config-file.ts'
export { applyDefaults } from './unplugin/apply-defaults.ts'
export { unpluginFactory } from './unplugin/unplugin-factory.ts'
export type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin = /* #__PURE__ */ createUnplugin(unpluginFactory)

export { plugin as unplugin, plugin as default }
