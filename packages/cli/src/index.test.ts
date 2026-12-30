import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readTelemetrySettings, writeTelemetrySettings } from '@internals/shared/cli'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from './index.ts'
import * as updateCheck from './utils/updateCheck.ts'
import * as updateNotice from './utils/updateNotice.ts'

vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

describe('run', () => {
  let stderr: Array<string>
  let kubbHome: string

  beforeEach(() => {
    stderr = []
    // Keeps every run away from the real `~/.kubb/telemetry.json`.
    kubbHome = mkdtempSync(path.join(tmpdir(), 'kubb-cli-home-'))
    vi.stubEnv('KUBB_HOME', kubbHome)
    vi.spyOn(console, 'error').mockImplementation((...args: Array<unknown>) => {
      stderr.push(args.join(' '))
    })
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    vi.stubEnv('CI', '')
    // Keeps every run away from the real update check, which reads ~/.kubb and calls npm.
    vi.spyOn(updateNotice, 'startUpdateNotice').mockReturnValue({ print: async () => {} })
  })

  afterEach(() => {
    rmSync(kubbHome, { recursive: true, force: true })
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.mocked(getAgentProfile).mockReturnValue({ isAgent: false })
    process.exitCode = undefined
  })

  it('ends an unknown flag with exit code 2 and no stack trace', async () => {
    await expect(run(['--nope'])).resolves.toBeUndefined()

    expect(process.exitCode).toBe(2)
    expect(stderr.join('\n')).toContain('Run the command with --help to see its arguments.')
    expect(stderr.join('\n')).not.toContain('AggregateError')
  })

  it.each(['--dry-run', '--check', '--force', '--no-lockfile'])('refuses %s of Kubb 5 on generate instead of writing the files', async (flag) => {
    await run(['generate', flag])

    expect(process.exitCode).toBe(2)
    expect(stderr.join('\n')).toContain('Run the command with --help to see its arguments.')
  })

  it('ends a missing positional argument with exit code 2', async () => {
    await run(['validate'])

    expect(process.exitCode).toBe(2)
  })

  it('prints the telemetry notice for a person and stores that it did', async () => {
    await run(['--nope'])

    expect(stderr.join('\n')).toContain('Kubb collects anonymous telemetry data')
    expect(readTelemetrySettings()).toMatchObject({ notifiedAt: expect.any(Number) })
  })

  it('leaves the telemetry notice out once this machine has seen it', async () => {
    writeTelemetrySettings({ notifiedAt: 1 })

    await run(['--nope'])

    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
  })

  it('leaves the telemetry notice out after kubb telemetry disable', async () => {
    writeTelemetrySettings({ enabled: false })

    await run(['--nope'])

    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
  })

  it.each([
    [['telemetry'], {}, 'Telemetry is enabled on this machine.', undefined],
    [['telemetry', 'status'], { enabled: false }, 'Telemetry is disabled on this machine.', false],
    [['telemetry', 'disable'], {}, 'Telemetry is disabled on this machine.', false],
    [['telemetry', 'enable'], { enabled: false }, 'Telemetry is enabled on this machine.', true],
  ])('runs kubb %j on a machine that stored %j', async (argv, stored, message, enabled) => {
    writeTelemetrySettings(stored)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await run(argv)

    expect(log.mock.calls.flat().join('\n')).toContain(message)
    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
    expect(readTelemetrySettings().enabled).toBe(enabled)
  })

  it('ends kubb telemetry with an unknown action with exit code 2', async () => {
    await run(['telemetry', 'pause'])

    expect(process.exitCode).toBe(2)
    expect(readTelemetrySettings()).toStrictEqual({})
  })

  it('leaves the telemetry notice out when an AI coding agent runs it', async () => {
    vi.mocked(getAgentProfile).mockReturnValue({ isAgent: true, name: 'claude' })

    await run(['--nope'])

    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
  })

  it.each([
    [['--version'], true],
    [['add', '--help'], true],
    [['generate', '--nope'], false],
    [['--nope'], false],
    [['--version', '--json'], false],
  ])('prints the update notice for %j: %s', async (argv, expected) => {
    vi.mocked(updateNotice.startUpdateNotice).mockRestore()
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const isTTY = process.stderr.isTTY
    Object.defineProperty(process.stderr, 'isTTY', { value: true, configurable: true })
    vi.spyOn(console, 'log').mockImplementation(() => {})

    try {
      await run(argv)
    } finally {
      Object.defineProperty(process.stderr, 'isTTY', { value: isTTY, configurable: true })
    }

    const notice = stderr.join('\n').includes('Update the kubb package, then run kubb update.')
    expect(notice).toBe(expected)
  })
})
