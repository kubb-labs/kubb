import { createRollupPlugin } from 'unplugin'

import { unpluginFactory } from './unplugin-factory.ts'

export default createRollupPlugin(unpluginFactory)
