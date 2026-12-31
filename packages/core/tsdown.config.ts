import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

export default defineConfig(packageBuild({ external: ['vitest'], bundled: ['tinyexec', 'verkit', 'zod'] }))
