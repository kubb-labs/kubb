import { createWebpackPlugin } from 'unplugin'
import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/webpack` instead. Removed in Kubb v6. */
export default createWebpackPlugin(unpluginFactory)
