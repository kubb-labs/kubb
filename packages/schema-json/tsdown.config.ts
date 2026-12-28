import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(packageBuilds({ deps: { neverBundle: [/^@kubb\//], alwaysBundle: [/@internals/], onlyBundle: false } }))
