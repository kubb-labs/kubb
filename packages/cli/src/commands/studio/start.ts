import { configArg, logLevelArg, studioConnectionArgs, studioPermissionArgs } from '../shared.ts'
import { studioCommand } from './studioCommand.ts'

const args = {
  ...configArg,
  ...studioConnectionArgs,
  ...studioPermissionArgs,
  attach: {
    type: 'boolean',
    short: 'a',
    description: 'Stay attached to this terminal instead of running in the background, as CI and containers need',
    default: false,
  },
  open: {
    type: 'boolean',
    description: 'Open the approval page in a browser while pairing',
    default: true,
    negatable: true,
  },
  ...logLevelArg,
} as const

/** Pairs first when this project has no pairing, then connects in the background, or in this terminal with `--attach`. */
export const command = studioCommand({
  name: 'start',
  description: 'Connect this project to Kubb Studio, pairing first when needed. Runs in the background unless --attach.',
  examples: [
    'kubb studio start',
    'kubb studio start --attach',
    'kubb studio start --allow-read --allow-write',
    'kubb studio start --url http://localhost:3000',
    'KUBB_STUDIO_PAIRING_CODE=<code> kubb studio start --allow-write --no-open',
  ].join('\n'),
  args,
  block: (values) => !!values.attach,
  async action(options, values) {
    const { connect, prepareConnection } = await import('../../runners/studio/run.ts')
    if (values.attach) return connect(options)
    const { startWorker } = await import('../../runners/studio/background.ts')
    return startWorker(options, () => prepareConnection(options))
  },
})

/** `kubb studio connect`, the older name of `kubb studio start --attach`. */
export const attachCommand = studioCommand({
  name: 'connect',
  description: 'Connect this project to Kubb Studio in this terminal, the same as `kubb studio start --attach`.',
  args,
  block: true,
  async action(options) {
    const { connect } = await import('../../runners/studio/run.ts')
    await connect(options)
  },
})
