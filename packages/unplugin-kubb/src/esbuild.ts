import { createEsbuildPlugin } from 'unplugin'

import { unpluginFactory } from './unplugin-factory.ts'

export default createEsbuildPlugin(unpluginFactory)
