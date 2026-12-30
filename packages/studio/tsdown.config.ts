import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

const entry = { index: 'src/index.ts', protocol: 'src/protocol.ts', cli: 'src/cli/index.ts' }

export default defineConfig(packageBuilds({ entry: { ...entry, worker: 'src/cli/worker.ts' }, dtsEntry: entry }))
