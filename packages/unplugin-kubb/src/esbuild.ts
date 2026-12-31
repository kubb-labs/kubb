import { createEsbuildPlugin } from 'unplugin'

import { unpluginFactory } from './unplugin/unplugin-factory.ts'

export default createEsbuildPlugin(unpluginFactory)
