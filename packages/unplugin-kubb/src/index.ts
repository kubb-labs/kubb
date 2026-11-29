import { createUnplugin } from 'unplugin'
import { unpluginFactory } from './unpluginFactory.ts'

export { configFileCandidates, findConfigFile, loadConfigFile } from '@internals/shared'
export { generateModule, selectConfig } from './generateModule.ts'
export { applyDefaults } from '@internals/shared/defaults'
export { unpluginFactory } from './unpluginFactory.ts'
export type { Options, UnpluginKubbOptions } from './unpluginFactory.ts'

const plugin = /* #__PURE__ */ createUnplugin(unpluginFactory)

export { plugin as unplugin, plugin as default }
