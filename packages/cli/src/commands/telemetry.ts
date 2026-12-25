import { define } from 'gunshi'
import { isDebug, isDisabledByEnv } from '../telemetry.ts'
import { exitCode } from '../utils/exitCode.ts'
import { readTelemetrySettings, writeTelemetrySettings } from '../utils/telemetrySettings.ts'

const ACTIONS = ['status', 'enable', 'disable'] as const
type Action = (typeof ACTIONS)[number]

function isAction(value: string): value is Action {
  return ACTIONS.includes(value as Action)
}

/** Prints whether this machine sends telemetry, and what overrides that for this run. */
function printStatus(): void {
  const enabled = readTelemetrySettings().enabled !== false
  console.log(`Telemetry is ${enabled ? 'enabled' : 'disabled'} on this machine.`)
  if (!enabled) return
  // An opt-out variable wins over the stored setting.
  if (isDisabledByEnv()) console.log('DO_NOT_TRACK or KUBB_DISABLE_TELEMETRY is set, so this run sends nothing.')
  if (isDebug()) console.log('KUBB_TELEMETRY_DEBUG is set, so a run prints its payload and sends nothing.')
}

function fail(code: number, message: string): void {
  process.exitCode = code
  console.error(message)
}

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
    const action = values.action ?? 'status'
    if (!isAction(action)) return fail(exitCode.usage, `Unknown action "${action}". Use ${ACTIONS.join(', ')}.`)
    if (action !== 'status' && !writeTelemetrySettings({ enabled: action === 'enable' })) {
      return fail(exitCode.failure, 'Could not save the telemetry setting. Set KUBB_DISABLE_TELEMETRY=1 to disable telemetry instead.')
    }
    printStatus()
  },
})
