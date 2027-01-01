import { createRolldownPlugin } from 'unplugin'

import { unpluginFactory } from './unpluginFactory.ts'

/** @deprecated Import `kubb/rolldown` instead. Removed in Kubb v6. */
export default createRolldownPlugin(unpluginFactory)
