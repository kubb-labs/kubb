import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    entry: { index: 'src/index.ts', protocol: 'src/protocol.ts' },
    // Loaded at run time for snapshots, never bundled. Not a peer dependency: npm 10 cannot resolve tsdown's own optional peers.
    deps: { neverBundle: [/^@kubb\//, 'tsdown'], alwaysBundle: [/@internals/] },
  }),
)
