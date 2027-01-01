import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readTelemetrySettings, writeTelemetrySettings } from '@kubb/core/internal/terminal'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from './index.ts'
import * as latestVersion from './version-check/latest-version.ts'
import * as versionNotice from './version-check/version-notice.ts'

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
    vi.stubEnv('KUBB_TELEMETRY_DEBUG', '')
    vi.stubEnv('CI', '')
    // Keeps every run away from the real update check, which reads ~/.kubb and calls npm.
    vi.spyOn(versionNotice, 'startVersionNotice').mockReturnValue({ print: async () => {} })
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
    expect(stderr.join('\n')).toContain('Unknown option: --nope')
    expect(stderr.join('\n')).toContain('kubb --help')
    expect(stderr.join('\n')).not.toContain('AggregateError')
  })

  it('refuses --check of Kubb 5 on generate instead of writing the files', async () => {
    await run(['generate', '--check'])

    expect(process.exitCode).toBe(2)
    expect(stderr.join('\n')).toContain('kubb generate --help')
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
    { action: 'status', stored: { enabled: false }, message: 'Telemetry is disabled on this machine.', enabled: false },
    { action: 'disable', stored: {}, message: 'Telemetry is disabled on this machine.', enabled: false },
    { action: 'enable', stored: { enabled: false }, message: 'Telemetry is enabled on this machine.', enabled: true },
  ])('runs kubb telemetry $action on a machine that stored $stored', async ({ action, stored, message, enabled }) => {
    writeTelemetrySettings(stored)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await run(['telemetry', action])

    expect(log.mock.calls.flat().join('\n')).toContain(message)
    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
    expect(readTelemetrySettings().enabled).toBe(enabled)
  })

  it('ends kubb telemetry with an unknown action with exit code 2', async () => {
    await run(['telemetry', 'pause'])

    expect(process.exitCode).toBe(2)
    expect(readTelemetrySettings()).toStrictEqual({})
  })

  it('prints the telemetry state as one JSON document with --json', async () => {
    writeTelemetrySettings({ enabled: false })
    using stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await run(['telemetry', 'status', '--json'])

    const printed = [...stdout.mock.calls.map(([chunk]) => String(chunk)), ...log.mock.calls.flat().map(String)].join('')
    expect(JSON.parse(printed)).toStrictEqual({ telemetry: { enabled: false, disabledByEnv: false, debug: false } })
  })

  it('reports an argument error as one line of JSON on stderr with --json', async () => {
    using write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await run(['validate', '--json'])

    const printed = [...write.mock.calls.map(([chunk]) => String(chunk)), ...stderr].join('')
    expect(process.exitCode).toBe(2)
    expect(JSON.parse(printed)).toMatchObject({
      status: 'action_required',
      reason: 'required_positional',
      next: [{ command: 'kubb validate --help' }],
    })
  })

  it('refuses --json on a command that does not print JSON', async () => {
    using write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await run(['studio', 'pair', '--json'])

    const printed = [...write.mock.calls.map(([chunk]) => String(chunk)), ...stderr].join('')
    expect(process.exitCode).toBe(2)
    expect(JSON.parse(printed)).toMatchObject({ status: 'action_required', reason: 'json_not_supported' })
  })

  it('refuses --json on a run that would ask for confirmation', async () => {
    using write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await run(['add', 'plugin-zod', '--json'])

    const printed = [...write.mock.calls.map(([chunk]) => String(chunk)), ...stderr].join('')
    expect(process.exitCode).toBe(2)
    expect(JSON.parse(printed)).toMatchObject({ status: 'error', reason: 'confirmation_required' })
  })

  it('prints the completion script of a shell', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await run(['complete', 'zsh'])

    expect(log.mock.calls.flat().join('\n')).toContain('#compdef kubb')
    expect(process.exitCode).toBeUndefined()
  })

  it('answers the shell with the values of an argument', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await run(['complete', '--', 'telemetry', ''])

    expect(log.mock.calls.flat().join('\n')).toMatch(/status\tShow the setting/)
  })

  it('refuses --json with --watch on generate', async () => {
    await run(['generate', '--watch', '--json'])

    expect(process.exitCode).toBe(2)
  })

  it('leaves the telemetry notice out when an AI coding agent runs it', async () => {
    vi.mocked(getAgentProfile).mockReturnValue({ isAgent: true, name: 'claude' })

    await run(['--nope'])

    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
  })

  it.each([
    [['--version'], true],
    [['generate', '--nope'], false],
    [['--version', '--json'], false],
    [['--version', '--json=true'], false],
  ])('prints the update notice for %j: %s', async (argv, expected) => {
    vi.mocked(versionNotice.startVersionNotice).mockRestore()
    vi.spyOn(latestVersion, 'getLatestVersion').mockResolvedValue('999.0.0')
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
