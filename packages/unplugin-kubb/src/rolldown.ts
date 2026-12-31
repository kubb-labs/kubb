import { createRolldownPlugin, type UnpluginInstance } from 'unplugin'

import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['rolldown'] = createRolldownPlugin(unpluginFactory)

export default plugin
