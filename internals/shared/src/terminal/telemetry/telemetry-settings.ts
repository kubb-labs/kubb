import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { isRecord } from '@internals/utils'
import { resolveKubbDir } from '../kubb-dir.ts'

/** What `kubb telemetry` and the first-run notice store for this machine, in `~/.kubb/telemetry.json` (or `KUBB_HOME`). */
export type TelemetrySettings = {
  /** `false` after `kubb telemetry disable`. Unset means enabled. */
  enabled?: boolean | undefined
  /** When the telemetry notice was printed on this machine, in milliseconds since the epoch. */
  notifiedAt?: number | undefined
}

const FILE = 'telemetry.json'

/** The stored settings. Empty when the file is missing or unreadable, so a broken file never stops a run. */
export function readTelemetrySettings(): TelemetrySettings {
  try {
    const stored: unknown = JSON.parse(readFileSync(path.join(resolveKubbDir(), FILE), 'utf8'))
    if (!isRecord(stored)) return {}
    const { enabled, notifiedAt } = stored
    return { enabled: typeof enabled === 'boolean' ? enabled : undefined, notifiedAt: typeof notifiedAt === 'number' ? notifiedAt : undefined }
  } catch {
    return {}
  }
}

/**
 * Merges `settings` into the stored ones. Returns `false` when the file cannot be written, or when
 * the Kubb folder fell back to the OS temp directory, where a setting does not last.
 */
export function writeTelemetrySettings(settings: TelemetrySettings): boolean {
  try {
    const dir = resolveKubbDir()
    if (dir !== path.resolve(process.env.KUBB_HOME ?? path.join(homedir(), '.kubb'))) return false
    writeFileSync(path.join(dir, FILE), `${JSON.stringify({ ...readTelemetrySettings(), ...settings })}\n`)
    return true
  } catch {
    return false
  }
}
