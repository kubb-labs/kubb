import { applyDefaults as sharedApplyDefaults } from '@internals/shared/defaults'
import { createUnplugin } from 'unplugin'
import { unpluginFactory } from './unpluginFactory.ts'

export { configFileCandidates, findConfigFile, loadConfigFile } from '@internals/shared'
export { generateModule, selectConfig } from './generateModule.ts'
export { unpluginFactory } from './unpluginFactory.ts'
export type { Options, UnpluginKubbOptions } from './unpluginFactory.ts'

/** @deprecated Use `defineConfig` from `kubb/config`, which fills in the same defaults. Removed in Kubb v6. */
export const applyDefaults = sharedApplyDefaults

const plugin = /* #__PURE__ */ createUnplugin(unpluginFactory)

export { plugin as unplugin, plugin as default }
