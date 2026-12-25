import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readTelemetrySettings, writeTelemetrySettings } from './telemetrySettings.ts'

describe('telemetrySettings', () => {
  let home: string

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'kubb-home-'))
    vi.stubEnv('KUBB_HOME', home)
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await rm(home, { recursive: true, force: true })
  })

  it('reads nothing before a setting is stored', () => {
    expect(readTelemetrySettings()).toStrictEqual({})
  })

  it('merges a new setting into the stored ones', () => {
    expect(writeTelemetrySettings({ notifiedAt: 5 })).toBe(true)
    expect(writeTelemetrySettings({ enabled: false })).toBe(true)

    expect(readTelemetrySettings()).toStrictEqual({ enabled: false, notifiedAt: 5 })
  })

  it('reads nothing from a broken file or from values of the wrong type', async () => {
    await writeFile(join(home, 'telemetry.json'), '{ nope')
    expect(readTelemetrySettings()).toStrictEqual({})

    await writeFile(join(home, 'telemetry.json'), '{"enabled":"no","notifiedAt":"today"}')
    expect(readTelemetrySettings()).toStrictEqual({ enabled: undefined, notifiedAt: undefined })
  })

  it('stores nothing when the Kubb folder cannot be created, so the setting never lands in a temp folder', async () => {
    await writeFile(join(home, 'blocked'), '')
    vi.stubEnv('KUBB_HOME', join(home, 'blocked', 'kubb'))

    expect(writeTelemetrySettings({ enabled: false })).toBe(false)
  })
})
