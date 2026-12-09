import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    // tsdown compiles a build's `dist` at run time. It is a dependency, never bundled.
    deps: { neverBundle: [/^@kubb\//, 'tsdown'], alwaysBundle: [/@internals/] },
  }),
)
