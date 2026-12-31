import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

const entry = { index: 'src/index.ts', protocol: 'src/protocol.ts', cli: 'src/cli/index.ts' }

export default defineConfig(
  packageBuild({
    entry: { ...entry, worker: 'src/cli/worker.ts' },
    bundled: [
      '@clack/core',
      '@clack/prompts',
      'capnweb',
      'fast-string-truncated-width',
      'fast-string-width',
      'fast-wrap-ansi',
      'gunshi',
      'sisteransi',
      'tinyexec',
    ],
  }),
)
