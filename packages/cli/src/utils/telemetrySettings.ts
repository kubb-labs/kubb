import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { resolveKubbDir } from '@kubb/core'

/** What `kubb telemetry` and the first-run notice store for this machine, in `~/.kubb/telemetry.json` (or `KUBB_HOME`). */
export type TelemetrySettings = {
  /** `false` after `kubb telemetry disable`. Unset means enabled. */
  enabled?: boolean
  /** When the telemetry notice was printed on this machine, in milliseconds since the epoch. */
  notifiedAt?: number
}

const FILE = 'telemetry.json'

/** The stored settings. Empty when the file is missing or unreadable, so a broken file never stops a run. */
export function readTelemetrySettings(): TelemetrySettings {
  try {
    const { enabled, notifiedAt } = JSON.parse(readFileSync(path.join(resolveKubbDir(), FILE), 'utf8')) as TelemetrySettings
    return { enabled: typeof enabled === 'boolean' ? enabled : undefined, notifiedAt: typeof notifiedAt === 'number' ? notifiedAt : undefined }
  } catch {
    return {}
  }
}

/** Merges `settings` into the stored ones. Returns `false` when the file cannot be written. */
export function writeTelemetrySettings(settings: TelemetrySettings): boolean {
  try {
    writeFileSync(path.join(resolveKubbDir(), FILE), `${JSON.stringify({ ...readTelemetrySettings(), ...settings })}\n`)
    return true
  } catch {
    return false
  }
}
