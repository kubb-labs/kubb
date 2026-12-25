import { define } from 'gunshi'
import { isDebug, isDisabledByEnv } from '../telemetry.ts'
import { exitCode } from '../utils/exitCode.ts'
import { readTelemetrySettings, writeTelemetrySettings } from '../utils/telemetrySettings.ts'

const ACTIONS = ['status', 'enable', 'disable'] as const

/** Shows or changes whether this machine sends telemetry. The choice is stored in `~/.kubb/telemetry.json`. */
export const command = define({
  name: 'telemetry',
  description: 'Show, enable, or disable anonymous telemetry on this machine.',
  examples: ['kubb telemetry status', 'kubb telemetry disable', 'kubb telemetry enable'].join('\n'),
  args: {
    action: {
      type: 'positional',
      description: 'status, enable, or disable. Defaults to status',
      required: false,
    },
  },
  run({ values }) {
    const action = (values.action ?? 'status') as (typeof ACTIONS)[number]
    if (!ACTIONS.includes(action)) {
      process.exitCode = exitCode.usage
      console.error(`Unknown action "${action}". Use ${ACTIONS.join(', ')}.`)
      return
    }
    if (action !== 'status' && !writeTelemetrySettings({ enabled: action === 'enable' })) {
      process.exitCode = exitCode.failure
      console.error('Could not save the telemetry setting. Set KUBB_DISABLE_TELEMETRY=1 to disable telemetry instead.')
      return
    }

    const enabled = readTelemetrySettings().enabled !== false
    console.log(`Telemetry is ${enabled ? 'enabled' : 'disabled'} on this machine.`)
    // An opt-out variable wins over the stored setting.
    if (enabled && isDisabledByEnv()) console.log('DO_NOT_TRACK or KUBB_DISABLE_TELEMETRY is set, so this run sends nothing.')
    if (enabled && isDebug()) console.log('KUBB_TELEMETRY_DEBUG is set, so a run prints its payload and sends nothing.')
  },
})
