import { createEsbuildPlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/esbuild` instead. Removed in Kubb v6. */
export default createEsbuildPlugin(unpluginFactory)
