import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    entry: { index: 'src/index.ts', protocol: 'src/protocol.ts' },
    // `tsdown` is loaded at run time from the project or PATH for snapshots, never bundled. It is no peer dependency,
    // since npm cannot resolve tsdown's own peers, so it is listed here.
    deps: { neverBundle: [/^@kubb\//, 'tsdown'], alwaysBundle: [/@internals/] },
  }),
)
