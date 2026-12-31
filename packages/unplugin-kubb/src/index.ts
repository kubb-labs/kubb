import { createUnplugin } from 'unplugin'
import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export { configFileCandidates, findConfigFile, loadConfigFile } from '@internals/shared'
export { generateModule, selectConfig } from './unplugin/generate-module.ts'
export { applyDefaults } from '@internals/shared/defaults'
export { unpluginFactory } from './unplugin/unplugin-factory.ts'
export type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin = /* #__PURE__ */ createUnplugin(unpluginFactory)

export { plugin as unplugin, plugin as default }
