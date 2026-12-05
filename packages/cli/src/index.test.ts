import { getAgentProfile } from 'gunshi/agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from './index.ts'

vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

describe('run', () => {
  let stderr: Array<string>

  beforeEach(() => {
    stderr = []
    vi.spyOn(console, 'error').mockImplementation((...args: Array<unknown>) => {
      stderr.push(args.join(' '))
    })
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    vi.stubEnv('CI', '')
  })

  afterEach(() => {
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

  it('ends an unknown flag under --check with exit code 2, which --check keeps for failures', async () => {
    await run(['generate', '--check', '--nope'])

    expect(process.exitCode).toBe(2)
  })

  it('ends a missing positional argument with exit code 2', async () => {
    await run(['validate'])

    expect(process.exitCode).toBe(2)
  })

  it('prints the telemetry notice for a person', async () => {
    await run(['--nope'])

    expect(stderr.join('\n')).toContain('Kubb collects anonymous telemetry data')
  })

  it('leaves the telemetry notice out when an AI coding agent runs it', async () => {
    vi.mocked(getAgentProfile).mockReturnValue({ isAgent: true, name: 'claude' })

    await run(['--nope'])

    expect(stderr.join('\n')).not.toContain('Kubb collects anonymous telemetry data')
  })
})
