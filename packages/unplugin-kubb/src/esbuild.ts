import { createEsbuildPlugin, type UnpluginInstance } from 'unplugin'

import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['esbuild'] = createEsbuildPlugin(unpluginFactory)

export default plugin
