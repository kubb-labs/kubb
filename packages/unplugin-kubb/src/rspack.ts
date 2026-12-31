import { createRspackPlugin, type UnpluginInstance } from 'unplugin'

import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['rspack'] = createRspackPlugin(unpluginFactory)

export default plugin
