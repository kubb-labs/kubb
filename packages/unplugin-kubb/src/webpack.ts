import { createWebpackPlugin, type UnpluginInstance } from 'unplugin'
import { unpluginFactory, type UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

const plugin: UnpluginInstance<UnpluginKubbOptions | undefined>['webpack'] = createWebpackPlugin(unpluginFactory)

export default plugin
