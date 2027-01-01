import { createVitePlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/vite` instead. Removed in Kubb v6. */
export default createVitePlugin(unpluginFactory)
