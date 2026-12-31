import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  // tsdown compiles a build's `dist` at run time. It is a dependency, never bundled.
  packageBuilds({ external: ['tsdown'] }),
)
