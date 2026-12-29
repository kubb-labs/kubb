import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(packageBuilds({ entry: ['src/*.ts', '!src/*.test.ts'] }))
