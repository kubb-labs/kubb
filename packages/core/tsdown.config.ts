import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(packageBuilds({ external: ['vitest'], bundled: ['tinyexec', 'verkit', 'zod'] }))
