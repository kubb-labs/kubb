import { createWebpackPlugin } from 'unplugin'
import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export default createWebpackPlugin(unpluginFactory)
