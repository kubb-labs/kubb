import { createVitePlugin } from 'unplugin'

import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export default createVitePlugin(unpluginFactory)
