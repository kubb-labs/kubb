import { createRolldownPlugin } from 'unplugin'

import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export default createRolldownPlugin(unpluginFactory)
