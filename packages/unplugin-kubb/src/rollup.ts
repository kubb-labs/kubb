import { createRollupPlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/rollup` instead. Removed in Kubb v6. */
export default createRollupPlugin(unpluginFactory)
