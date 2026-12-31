import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

export default defineConfig(packageBuild({ entry: ['src/*.ts', '!src/*.test.ts'] }))
