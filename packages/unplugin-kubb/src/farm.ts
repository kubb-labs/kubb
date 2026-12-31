import { createFarmPlugin, type UnpluginInstance } from 'unplugin'

import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['farm'] = createFarmPlugin(unpluginFactory)

export default plugin
