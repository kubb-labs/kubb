import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

// `defaults` is its own entry, so only the packages that apply the config defaults load the adapter, parsers and barrel plugin.
export default defineConfig(packageBuilds({ entry: { index: 'src/index.ts', defaults: 'src/defaults.ts' } }))
