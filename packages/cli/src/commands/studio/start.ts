import { configArg, logLevelArg, studioConnectionArgs, studioPermissionArgs } from '../shared.ts'
import { studioCommand } from './studioCommand.ts'

const connectionArgs = {
  ...configArg,
  ...studioConnectionArgs,
  ...studioPermissionArgs,
  open: {
    type: 'boolean',
    description: 'Open the approval page in a browser while pairing',
    default: true,
    negatable: true,
  },
  ...logLevelArg,
} as const

const args = {
  ...connectionArgs,
  attach: {
    type: 'boolean',
    short: 'a',
    description: 'Stay attached to this terminal instead of running in the background, as CI and containers need',
    default: false,
  },
} as const

const runArgs = {
  ...connectionArgs,
  detach: {
    type: 'boolean',
    short: 'd',
    description: 'Run in the background instead of this terminal, the same as `kubb studio start`',
    default: false,
  },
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

/**
 * `kubb studio run`: like `docker run`, stays in this terminal and pairs first when needed. `--detach`
 * hands it to the background worker, the same as `kubb studio start`.
 */
export const studioRunCommand = studioCommand({
  name: 'run',
  description: 'Connect this project to Kubb Studio in this terminal, pairing first when needed. Runs in the background with --detach.',
  examples: ['kubb studio run', 'kubb studio run --detach', 'kubb studio run --allow-read --allow-write'].join('\n'),
  args: runArgs,
  block: (values) => !values.detach,
  async action(options, values) {
    const { connect, prepareConnection } = await import('../../runners/studio/run.ts')
    if (!values.detach) return connect(options)
    const { startWorker } = await import('../../runners/studio/background.ts')
    return startWorker(options, () => prepareConnection(options))
  },
})
