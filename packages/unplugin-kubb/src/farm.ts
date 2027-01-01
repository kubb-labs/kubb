import { createFarmPlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/farm` instead. Removed in Kubb v6. */
export default createFarmPlugin(unpluginFactory)
