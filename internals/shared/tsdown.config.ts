import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

// `defaults` is its own entry, so only the packages that apply the config defaults load the adapter and barrel plugin.
// `cli` is one too, so only the packages with `kubb` commands load the prompts.
export default defineConfig(
  packageBuilds({ entry: { index: 'src/index.ts', cli: 'src/terminal/index.ts', defaults: 'src/config/apply-defaults.ts' }, bundled: ['tinyexec'] }),
)
