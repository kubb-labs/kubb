import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

export default defineConfig(packageBuild({ bundled: ['@types/json-schema', 'openapi-types'] }))
