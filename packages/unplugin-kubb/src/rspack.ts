import { createRspackPlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/rspack` instead. Removed in Kubb v6. */
export default createRspackPlugin(unpluginFactory)
