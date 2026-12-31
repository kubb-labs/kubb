import { createRollupPlugin, type UnpluginInstance } from 'unplugin'

import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['rollup'] = createRollupPlugin(unpluginFactory)

export default plugin
