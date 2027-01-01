import { CommandError, define, jsonArgs } from 'gunshi'
import { isDebug, isDisabledByEnv, readTelemetrySettings, writeTelemetrySettings } from '@kubb/core/internal/terminal'

const ACTIONS = ['status', 'enable', 'disable'] as const
type Action = (typeof ACTIONS)[number]

function isAction(value: string): value is Action {
  const actions: ReadonlyArray<string> = ACTIONS
  return actions.includes(value)
}

/** Reads the action, so gunshi reports another word as an argument error. */
function parseAction(value: string): Action {
  if (!isAction(value)) throw new Error(`expected ${ACTIONS.join(', ')}`)

  return value
}

/** Shows or changes whether this machine sends telemetry. The choice is stored in `~/.kubb/telemetry.json`. */
export const command = define({
  name: 'telemetry',
  description: 'Show, enable, or disable anonymous telemetry on this machine.',
  examples: ['kubb telemetry status', 'kubb telemetry disable', 'kubb telemetry enable', 'kubb telemetry status --json'].join('\n'),
  args: {
    ...jsonArgs,
    action: {
      type: 'positional',
      description: 'status, enable, or disable. Defaults to status',
      required: false,
      parse: parseAction,
    },
  },
  run(ctx) {
    const action = ctx.values.action ?? 'status'
    if (action !== 'status' && !writeTelemetrySettings({ enabled: action === 'enable' })) {
      throw new CommandError('Could not save the telemetry setting. Set KUBB_DISABLE_TELEMETRY=1 to disable telemetry instead.', { code: 'not_saved' })
    }

    const enabled = readTelemetrySettings().enabled !== false
    // An opt-out variable wins over the stored setting.
    const disabledByEnv = isDisabledByEnv()
    const debug = isDebug()
    ctx.log(`Telemetry is ${enabled ? 'enabled' : 'disabled'} on this machine.`)
    if (enabled && disabledByEnv) ctx.log('DO_NOT_TRACK or KUBB_DISABLE_TELEMETRY is set, so this run sends nothing.')
    if (enabled && debug) ctx.log('KUBB_TELEMETRY_DEBUG is set, so a run prints its payload and sends nothing.')

    return { telemetry: { enabled, disabledByEnv, debug } }
  },
})
